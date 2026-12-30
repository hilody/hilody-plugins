#!/usr/bin/env python3
"""Export the pictures of the dialog lyrics skins from the drawings of the mockup.

Writes src/lyrics/<id>/assets/: the frame at two pixels to the dp, the mark at
48 px, the scene tiles at three times 480 x 520 dp (pixel art at its own size,
drawn sharp by the app). Needs `google-chrome` on PATH; a rerun on the same
Chrome gives the same bytes.

  python3 -I tools/export_dialog.py /path/to/mockups

_lyrics-game.js of that folder is run as code by the browser: point this only at
a checkout you trust.
"""
import base64
import html
import json
import pathlib
import re
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
# Parts of the drawing file that need no page: (first words, words of what follows).
PARTS = (
    ("const SKINS=", "/* kiểu có sẵn"),
    ("const cache={}", "const COVER="),
    ("const rr=", "const scene=()=>"),
)
PAGE = r"""
const S={dark:false},out={};
const load=src=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=no;i.src=src});
const draw=async(src,w,h,q,type="image/webp")=>{const c=cv(w,h,()=>{}),g=c.getContext("2d");g.imageSmoothingEnabled=false;g.drawImage(await load(src),0,0,w,h);return c.toDataURL(type,q)};
// The lamp light of the stage lies level where two tiles meet, or the join shows as a crease: only the
// sky is squeezed, over the outer 270 px of each half (slope 0 at the edge); the shapes stay put.
const level=async url=>{
  const svg=decodeURIComponent(url.slice(url.indexOf(",")+1)),src=s=>`data:image/svg+xml,${encodeURIComponent(s)}`;
  const sky=cv(1440,1560,()=>{}),c=cv(1440,1560,()=>{}),g=c.getContext("2d");
  sky.getContext("2d").drawImage(await load(src(svg.slice(0,svg.indexOf("<circle"))+"</svg>")),0,0,1440,1560);
  for(let x=0;x<1440;x++){const d=x+.5-720,u=Math.max(0,Math.abs(d)-450)/270,a=Math.min(Math.abs(d),450)+270*(u-u*u/2);g.drawImage(sky,Math.floor(720+Math.sign(d)*a),0,1,1560,x,0,1,1560)}
  g.drawImage(await load(src(svg.replace(/<rect[^>]*url\(#a\)"\/>/,""))),0,0,1440,1560);
  return c.toDataURL("image/webp",.9)};
(async()=>{for(const[id,{lyrics:l}]of Object.entries(SKINS))for(const dark of l.dark?[false,true]:[false]){
  S.dark=dark;const c=dark?l.dark.colors:l.colors,pix=id=="pixel",end=dark?"-dark":"",type=pix?"image/png":"image/webp";
  out[`${id}/${(dark?l.dark.frame:l.frame.image)}`]=FRAME[id](c).toDataURL(type,1);
  if(!dark)out[`${id}/${l.mark.image}`]=await draw(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 20 20">${MARK[id](c)}</svg>`)}`,48,48,1,type);
  const layers=SCENE[id](),names=dark?l.dark.scene:l.scene.layers.map(x=>x.image);
  for(let i=0;i<names.length;i++){const url=layers[i].slice(layers[i].indexOf("data:"),-2);
    out[`${id}/${names[i]}`]=id=="puppet"&&!i?await level(url):await draw(url,pix?120:1440,pix?130:1560,pix?1:.9,type)}}
  document.body.innerHTML=`<pre>${JSON.stringify(out)}</pre>`})();
"""


def main(argv: list) -> None:
    if len(argv) != 1:
        raise SystemExit(__doc__)
    source = (pathlib.Path(argv[0]) / "_lyrics-game.js").read_text(encoding="utf-8")
    code = "".join(source[source.index(a):source.index(b, source.index(a))] for a, b in PARTS)
    with tempfile.TemporaryDirectory() as tmp:
        page = pathlib.Path(tmp) / "a.html"
        page.write_text(f'<!doctype html><meta charset="utf-8"><body><script>{code}{PAGE}</script>', encoding="utf-8")
        dom = subprocess.run(
            ["google-chrome", "--headless=new", "--disable-gpu", f"--user-data-dir={tmp}/profile",
             "--virtual-time-budget=60000", "--dump-dom", page.as_uri()],
            check=True, capture_output=True, text=True,
        ).stdout
    found = re.search(r"<pre>(.*)</pre>", dom, re.S)
    if not found:
        raise SystemExit("the page did not finish drawing")
    for name, url in sorted(json.loads(html.unescape(found[1])).items()):
        skin_id, path = name.split("/", 1)
        out = ROOT / "src" / "lyrics" / skin_id / path
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(base64.b64decode(url.split(",", 1)[1]))
        print(f"{name}: {out.stat().st_size} bytes")


if __name__ == "__main__":
    main(sys.argv[1:])
