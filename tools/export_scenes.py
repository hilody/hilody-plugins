#!/usr/bin/env python3
"""Export the pictures of the scene skins from their JavaScript drawings.

Writes src/seekbar/<id>/assets/{rest,played,thumb}.webp at three times the drawn
size (lossless WebP, no metadata, so a rerun gives the same bytes on the same
tool versions) and prints the thumb numbers that skin.json must declare. A thumb
with frames becomes one horizontal strip; a skin with particles also gets
flake.webp. It also writes the full-colour or tinted particle pictures listed in
AREA_ART, some of them for skins that are not scenes.

Needs `node`, `rsvg-convert` (librsvg) and `magick` (ImageMagick) on PATH:

  nix shell 'nixpkgs#nodejs' 'nixpkgs#librsvg' 'nixpkgs#imagemagick' -c python3 -I tools/export_scenes.py /path/to/mockups

With --lyrics it writes only the two pictures of each lyrics scene
(assets/lyrics-{rest,played}.webp, 168 dp wide, three times that in pixels), from
_lyrics-skin-scene.js, also run as code by node.

The mockups folder holds _seekbar-scene.js, _seekbar-scene-art.js and
_seekbar-area.js (only particle drawings are read from the last). The first two are
run as code by node: point this only at a checkout you trust.
"""
import json
import pathlib
import re
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCALE = 3
BAND = 72
SKINS = ("lantern", "garden", "lotus", "hanoi", "glass", "snowplow", "snowball")
# A 32-frame strip at three times would pass the app's 2048 px side limit.
THUMB_SCALE = {"snowball": 2}
# Thumbs whose drawing spills out of its own viewBox (the mockup lets it show):
# export this wider box instead, or the edge is cut off.
THUMB_VIEW = {
    "garden": (0, 0, 33, 24.2),
    "hanoi": (-0.4, 0, 32.8, 29.9),
    "snowplow": (0, 0, 32.2, 27.6),
}
# Falling snow (mockups/mobile/00-seekbar-snowfall.html): one colour, no rim, drawn 1 dp
# narrower than its box, as the page's canvas paints it. It replaces the emitter of the drawing file, which the page overrides too.
SNOWFALL = {"snowball": (4.5, "#8fbbe2")}
# Particles drawn in _seekbar-area.js: (skin, drawing in AR.ART, size in dp, file).
AREA_ART = (
    ("lotus", "lotus", (12, 12), "petal.webp"),
    ("sakura", "petal", (13, 13), "petal.webp"),
    ("sakura-strands", "petal", (13, 13), "petal.webp"),
    ("autumn", "maple", (14, 14), "maple.webp"),
    ("matrix", "rain", (9, 26), "rain.webp"),  # black, tinted by the app
)
# Lyrics scenes: skin -> tileHeight in dp, the numbers of _lyrics-skin-scene.js.
LYRICS = {"lantern": 360, "garden": 372}
LYRICS_WIDTH = 168
# Only the drawings of that file: the rest of it needs a whole page to run.
LYRICS_JS = r"""
const src=require("fs").readFileSync(process.argv[1]+"/_lyrics-skin-scene.js","utf8");
const art=src.slice(src.indexOf("const TAU="),src.indexOf("const THUMB="));
const ART=new Function(art+";return ART")();
console.log(JSON.stringify(Object.fromEntries(JSON.parse(process.argv[2]).map(
  id=>[id,{rest:ART[id+"V"](false),played:ART[id+"V"](true)}]))));
"""
# The app's smallest particle box; a smaller flake is drawn centred in it.
MIN_PARTICLE = 4

# Loads both drawing files with the little of a browser they touch at load time.
JS = r"""
const fs=require("fs");
const [dir,ids]=[process.argv[1],JSON.parse(process.argv[2])];
const src=["_seekbar-scene-art.js","_seekbar-scene.js"].map(f=>fs.readFileSync(dir+"/"+f,"utf8"));
const [SCN,SCNA]=new Function("location",src.join("\n")+";return [SCN,SCNA]")({search:""});
console.log(JSON.stringify(Object.fromEntries(ids.map(id=>{
  const s=SCN.LIST[id];
  const t=s.thumb,thumbSvgs=t.frames?Array.from({length:t.frames},(_,i)=>SCNA.frames[t.s](i)):[SCN[t.s]];
  return [id,{w:s.w,base:s.base??62,thumb:t,thumbSvgs,emit:s.emit,rest:SCN[id](false),played:SCN[id](true)}];
}))));
"""


def read_drawings(mockups: pathlib.Path) -> dict:
    out = subprocess.run(
        ["node", "-e", JS, "--", str(mockups.resolve()), json.dumps(SKINS)],
        check=True, capture_output=True, text=True,
    )
    return json.loads(out.stdout)


def rasterize(svg: str, width: int, height: int, out: pathlib.Path, black: bool = False) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        src = pathlib.Path(tmp) / "a.svg"
        png = pathlib.Path(tmp) / "a.png"
        src.write_text(svg, encoding="utf-8")
        subprocess.run(
            ["rsvg-convert", "-w", str(width), "-h", str(height), "-o", str(png), str(src)],
            check=True,
        )
        # The app tints `rest` and keeps only its alpha, so drop its colours.
        tint = ["-channel", "RGB", "-evaluate", "set", "0", "+channel"] if black else []
        subprocess.run(
            ["magick", str(png), *tint, "-strip", "-define", "webp:lossless=true",
             "-define", "webp:method=6", str(out)],
            check=True,
        )


def thumb_svg(svg: str, view: tuple) -> str:
    """The thumb drawing as a standalone file showing [view]."""
    start = svg.index('viewBox="')
    end = svg.index('"', start + len('viewBox="')) + 1
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" '
        f'viewBox="{" ".join(map(str, view))}"' + svg[end:]
    )


def strip_svg(frames: list, view: tuple) -> str:
    """The frames side by side, each clipped to its own cell."""
    w, h = view[2:]
    cells = "".join(
        thumb_svg(svg, view).replace("<svg ", f'<svg x="{i * w}" width="{w}" height="{h}" ', 1)
        for i, svg in enumerate(frames)
    )
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w * len(frames)} {h}">{cells}</svg>'


def flake_svg(diameter: float, box: float) -> str:
    """The particle _seekbar-snow.js paints on its canvas: white with a 1 dp blue rim."""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {box} {box}">'
        f'<circle cx="{box / 2}" cy="{box / 2}" r="{diameter / 2 - 0.5}" fill="#fff" stroke="#6f9fc9"/></svg>'
    )


def export(skin_id: str, d: dict, out_dir: pathlib.Path) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    for name in ("rest", "played"):
        rasterize(d[name], d["w"] * SCALE, BAND * SCALE, out_dir / f"{name}.webp", black=name == "rest")

    t = d["thumb"]
    frames = d["thumbSvgs"]
    drawn = frames[0].split('viewBox="0 0 ')[1].split('"')[0]
    vw, vh = map(float, drawn.split())
    x, y, w, h = THUMB_VIEW.get(skin_id, (0, 0, vw, vh))
    # The mockup draws the viewBox into thumb.w x thumb.h; a wider box keeps
    # that scale, shrunk only as far as the app's 32 dp limit asks.
    scale = min(t["w"] / vw, 32 / w, 32 / h)
    size = [round(w * scale, 1), round(h * scale, 1)]
    k = THUMB_SCALE.get(skin_id, SCALE)
    rasterize(
        strip_svg(frames, (x, y, w, h)),
        round(size[0] * k) * len(frames), round(size[1] * k), out_dir / "thumb.webp",
    )
    if skin_id in SNOWFALL:
        dot, fill = SNOWFALL[skin_id]
        rasterize(
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {dot} {dot}">'
            f'<circle cx="{dot / 2}" cy="{dot / 2}" r="{dot / 2 - 0.5}" fill="{fill}"/></svg>',
            round(dot * SCALE), round(dot * SCALE), out_dir / "flake.webp",
        )
    elif "emit" in d:
        box = max(d["emit"]["size"], MIN_PARTICLE)
        rasterize(flake_svg(d["emit"]["size"], box), box * SCALE, box * SCALE, out_dir / "flake.webp")
    anchor = [
        (t["ax"] * vw - x) / w,
        ((d["base"] - t["y"]) / t["h"] * vh - y) / h,
    ]
    return {
        "tileWidth": d["w"],
        "baseline": round(d["base"] / BAND, 2),
        "size": [int(v) if v == int(v) else v for v in size],
        "anchor": [round(v, 2) for v in anchor],
    }


def area_drawing(mockups: pathlib.Path, name: str) -> str:
    """The SVG of AR.ART.[name], read as text: that file needs a whole page to run."""
    source = (mockups / "_seekbar-area.js").read_text(encoding="utf-8")
    found = re.search(rf"\b{name}:`(<svg[^`]*</svg>)`", source)
    if not found:
        raise SystemExit(f"_seekbar-area.js has no drawing {name}")
    return found[1]


def export_lyrics(mockups: pathlib.Path) -> None:
    out = subprocess.run(
        ["node", "-e", LYRICS_JS, "--", str(mockups.resolve()), json.dumps(list(LYRICS))],
        check=True, capture_output=True, text=True,
    )
    for skin_id, pictures in json.loads(out.stdout).items():
        assets = ROOT / "src" / "seekbar" / skin_id / "assets"
        for name, svg in pictures.items():
            rasterize(
                svg, LYRICS_WIDTH * SCALE, LYRICS[skin_id] * SCALE,
                assets / f"lyrics-{name}.webp", black=name == "rest",
            )


def main(argv: list) -> None:
    lyrics = "--lyrics" in argv
    argv = [a for a in argv if a != "--lyrics"]
    if len(argv) != 1:
        raise SystemExit(__doc__)
    mockups = pathlib.Path(argv[0])
    if lyrics:
        export_lyrics(mockups)
        return
    for skin_id, d in read_drawings(mockups).items():
        print(skin_id, json.dumps(export(skin_id, d, ROOT / "src" / "seekbar" / skin_id / "assets")))
    for skin_id, name, (w, h), file in AREA_ART:
        out = ROOT / "src" / "seekbar" / skin_id / "assets" / file
        rasterize(area_drawing(mockups, name), w * SCALE, h * SCALE, out)


if __name__ == "__main__":
    main(sys.argv[1:])
