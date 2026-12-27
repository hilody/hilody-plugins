#!/usr/bin/env python3
"""Self-test for tools/check.py, tools/build.py, and tools/render_previews.py.

Usage:
  python3 -I tools/test_tools.py
"""
import copy
import importlib.util
import io
import json
import pathlib
import struct
import subprocess
import sys
import tempfile
import time
import zipfile

TOOLS = pathlib.Path(__file__).resolve().parent


def _load(name: str):
    spec = importlib.util.spec_from_file_location(name, TOOLS / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


check = _load("check")
build = _load("build")
render_previews = _load("render_previews")


def make_png(w: int, h: int, extra: bytes = b"") -> bytes:
    def chunk(tag: bytes, payload: bytes) -> bytes:
        return struct.pack(">I", len(payload)) + tag + payload + b"\0\0\0\0"

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + extra + chunk(b"IDAT", b"")


def base_skin() -> tuple[dict, dict[str, bytes]]:
    manifest = {
        "schema": 1,
        "id": "demo",
        "version": 1,
        "name": "Demo",
        "author": "hilody",
        "license": "CC0-1.0",
        "description": "Minimal seek bar skin for testing.",
        "preview": {
            "seekbar": {
                "light": "preview/seekbar-light.webp",
                "dark": "preview/seekbar-dark.webp",
            }
        },
        "seekbar": {
            "track": {"kind": "flat"},
        },
    }
    # Minimal valid static WebP VP8L header (800 x 320): bits = (w-1) | ((h-1) << 14)
    pv = make_webp_vp8l(800, 320)
    files = {
        "skin.json": json.dumps(manifest).encode("utf-8"),
        "preview/seekbar-light.webp": pv,
        "preview/seekbar-dark.webp": pv,
    }
    return manifest, files


def make_webp_vp8l(w: int, h: int, pad: int = 0) -> bytes:
    bits = ((w - 1) & 0x3FFF) | (((h - 1) & 0x3FFF) << 14)
    body = b"\x2f" + struct.pack("<I", bits) + (b"\0" * (16 + pad))
    return b"RIFF" + struct.pack("<I", 4 + 8 + len(body)) + b"WEBPVP8L" + struct.pack("<I", len(body)) + body


def expect_problem(label: str, manifest: dict, files: dict[str, bytes], expected_substr: str) -> None:
    try:
        check.validate("demo", manifest, files, expected_part="seekbar")
    except check.Problem as e:
        assert expected_substr in str(e), f"{label}: got {e!r}, expected {expected_substr!r}"
        return
    raise AssertionError(f"{label}: expected failure containing {expected_substr!r}, but passed")


def test_checks() -> None:
    # 1. Valid baseline passes
    m, f = base_skin()
    parts = check.validate("demo", m, f, expected_part="seekbar")
    assert parts == ["seekbar"], f"unexpected parts: {parts}"

    # 2. Unknown top-level key fails
    m, f = base_skin()
    m["typo"] = 123
    expect_problem("unknown top key", m, f, "typo: unknown key")

    # 3. Unknown seekbar key fails
    m, f = base_skin()
    m["seekbar"]["feedback"] = True
    expect_problem("unknown seekbar key", m, f, "seekbar.feedback: unknown key")

    # 4. Thumb 36 fails (max 32 x 32)
    m, f = base_skin()
    m["seekbar"]["thumb"] = {"image": "assets/t.png", "size": [36, 20]}
    f["assets/t.png"] = make_png(36, 20)
    expect_problem("thumb 36", m, f, "seekbar.thumb.size")

    # 5. Thumb 32 passes
    m, f = base_skin()
    m["seekbar"]["thumb"] = {"image": "assets/t.png", "size": [32, 32]}
    f["assets/t.png"] = make_png(32, 32)
    check.validate("demo", m, f, expected_part="seekbar")

    # 6. Preview 801 px fails
    m, f = base_skin()
    f["preview/seekbar-light.webp"] = make_webp_vp8l(801, 320)
    expect_problem("preview 801 px", m, f, "801x320")

    # 7. Preview over 100 KiB fails
    m, f = base_skin()
    f["preview/seekbar-dark.webp"] = make_webp_vp8l(800, 320, pad=100 * 1024)
    expect_problem("preview > 100 KiB", m, f, "100 KiB")

    # 8. Version above 1_000_000 fails (audit 10-01)
    m, f = base_skin()
    m["version"] = 2_147_483_647
    expect_problem("version > 1_000_000", m, f, "version")

    # 9. Multiline description fails
    m, f = base_skin()
    m["description"] = "Line one\nLine two"
    expect_problem("multiline description", m, f, "single paragraph")

    # 10. Name > 40 chars fails
    m, f = base_skin()
    m["name"] = "x" * 41
    expect_problem("name > 40", m, f, "1..40")

    # 11. Manifest > 256 KiB fails
    m, f = base_skin()
    f["skin.json"] = b"{" + b" " * (256 * 1024) + b"}"
    expect_problem("manifest > 256 KiB", m, f, "256 KiB")

    # 12. Legacy plugin metadata key fails
    m, f = base_skin()
    m["metadata"] = {"apiVersion": 1}
    expect_problem("legacy metadata key", m, f, "metadata: unknown key")

    # 13. Single-string preview for both themes passes
    m, f = base_skin()
    pv = f["preview/seekbar-light.webp"]
    m["preview"]["seekbar"] = "preview/seekbar.webp"
    f = {"skin.json": json.dumps(m).encode("utf-8"), "preview/seekbar.webp": pv}
    parts = check.validate("demo", m, f, expected_part="seekbar")
    assert parts == ["seekbar"], f"unexpected parts for single preview: {parts}"

    # 14. Invalid preview type fails cleanly
    m, f = base_skin()
    m["preview"]["seekbar"] = 123
    expect_problem("preview wrong type", m, f, "preview.seekbar")

    # 15. Unhashable / wrong JSON types produce Problem, not TypeError traceback
    m, f = base_skin()
    m["seekbar"]["track"] = {"kind": []}
    expect_problem("kind list", m, f, "seekbar.track.kind")

    m, f = base_skin()
    m["seekbar"]["track"] = {"kind": "bars", "density": ["x"]}
    expect_problem("density list", m, f, "seekbar.track.density")

    m, f = base_skin()
    m["seekbar"]["track"] = []
    expect_problem("track list", m, f, "seekbar.track")

    m, f = base_skin()
    m["seekbar"] = []
    expect_problem("seekbar list", m, f, "seekbar")

    m, f = base_skin()
    m["preview"] = []
    expect_problem("preview list", m, f, "preview")

    # 16. Text length counts Unicode code points (40 emojis pass, 41 fail)
    m, f = base_skin()
    m["name"] = "🎵" * 40
    check.validate("demo", m, f, expected_part="seekbar")
    m["name"] = "🎵" * 41
    expect_problem("name 41 code points", m, f, "1..40")


def scene_skin(tile=120, px=(360, 216)) -> tuple[dict, dict[str, bytes]]:
    m, f = base_skin()
    m["seekbar"] = {
        "track": {"kind": "scene", "rest": "assets/r.png", "played": "assets/p.png", "tileWidth": tile},
        "baseline": 0.86,
        "thumb": {"image": "assets/t.png", "size": [20, 20], "anchor": [0.5, 1]},
    }
    f["assets/r.png"] = make_png(*px)
    f["assets/p.png"] = make_png(*px)
    f["assets/t.png"] = make_png(60, 60)
    return m, f


def test_scene_checks() -> None:
    def ok(m, f, warning: str | None = None) -> None:
        check.validate("demo", m, f, expected_part="seekbar")
        got = check.seekbar_warnings(m["seekbar"])
        if warning is None:
            assert got == [], got
        else:
            assert len(got) == 1 and warning in got[0], got

    m, f = scene_skin()
    m["seekbar"]["track"]["restTint"] = "onSurface"
    ok(m, f)
    # Up to 2 % off the exact aspect, or one pixel on a small picture, is rounding.
    ok(*scene_skin(px=(367, 216)))
    ok(*scene_skin(tile=25, px=(26, 72)))
    expect_problem("2 % over", *scene_skin(px=(370, 216)), "not 120 x 72")
    expect_problem("2 px over", *scene_skin(tile=25, px=(27, 72)), "not 25 x 72")
    # Pictures of the right aspect, so only the range can reject them.
    expect_problem("tile too narrow", *scene_skin(tile=23, px=(69, 216)), "24..144")
    expect_problem("tile too wide", *scene_skin(tile=145, px=(435, 216)), "24..144")

    for key, value, why in (
        ("rest", None, "seekbar.track.rest"),
        ("played", "assets/nope.png", "seekbar.track.played"),
        ("tileWidth", "120", "seekbar.track.tileWidth"),
        ("restTint", "red", "seekbar.track.restTint"),
        ("density", "mid", "seekbar.track.density: not a key"),
    ):
        m, f = scene_skin()
        if value is None:
            del m["seekbar"]["track"][key]
        else:
            m["seekbar"]["track"][key] = value
        expect_problem(f"scene {key}={value!r}", m, f, why)

    m, f = scene_skin()
    f["assets/p.png"] = make_png(357, 216)
    expect_problem("scene pictures differ", m, f, "but rest is 360x216")
    expect_problem("scene aspect", *scene_skin(px=(380, 216)), "not 120 x 72")

    ok(*scene_skin(tile=144, px=(432, 216)), warning="stretched")
    # -16 % on a 340 dp bar: just past the 12 % limit.
    ok(*scene_skin(tile=135, px=(405, 216)), warning="stretched")
    m, f = scene_skin()
    del m["seekbar"]["thumb"], f["assets/t.png"]
    ok(m, f, warning="without a thumb")


def test_motion_checks() -> None:
    def thumb_skin(**extra) -> tuple[dict, dict[str, bytes]]:
        m, f = base_skin()
        m["seekbar"]["thumb"] = {"image": "assets/t.png", "size": [20, 20], **extra}
        f["assets/t.png"] = make_png(20, 20)
        return m, f

    m, f = thumb_skin(bob=[6, 8], sway=[15, 1], bounce=[0, 0.3], pulse=0.4, grow=[0.2, 1])
    check.validate("demo", m, f, expected_part="seekbar")
    m, f = thumb_skin(frames=4, loop=[1, 3])
    check.validate("demo", m, f, expected_part="seekbar")
    for loop in ([1, 4], [3, 1], [-1, 2], [1], 1, [True, 2]):
        m, f = thumb_skin(frames=4, loop=loop)
        expect_problem(f"loop {loop}", m, f, "seekbar.thumb.loop")
    lottie = json.dumps(
        {"v": "5.7", "fr": 30, "ip": 0, "op": 30, "w": 32, "h": 32, "layers": [{"ty": 3, "ind": 1, "ks": {}}]}
    ).encode("utf-8")
    m, f = base_skin()
    m["seekbar"]["thumb"] = {"lottie": "assets/t.json", "size": [20, 20], "bob": [1, 2],
                             "sway": [5, 2], "bounce": [2, 0.5], "pulse": 0.2, "grow": [1, 0.2]}
    f["assets/t.json"] = lottie
    check.validate("demo", m, f, expected_part="seekbar")

    for key, value in (
        ("bob", [7, 2]),
        ("bob", [-1, 2]),
        ("bob", [1, 0.5]),
        ("bob", [1, 9]),
        ("sway", [16, 2]),
        ("sway", [1, 0.5]),
        ("sway", [1, 9]),
        ("bounce", [7, 0.5]),
        ("bounce", [1, 0.2]),
        ("bounce", [1, 2]),
        ("bounce", 3),
        ("pulse", -0.1),
        ("pulse", 0.5),
        ("pulse", [0.2]),
        ("grow", [0.1, 1]),
        ("grow", [1, 1.1]),
        ("grow", 0.5),
        ("grow", [0.5]),
    ):
        expect_problem(f"{key}={value}", *thumb_skin(**{key: value}), f"seekbar.thumb.{key}")

    m, f = base_skin()
    em = {"image": "assets/e.png", "size": [8, 8], "rate": 1, "life": [1, 1],
          "velocity": {"x": [0, 0], "y": [0, 0]}, "follow": "music"}
    m["seekbar"]["emitter"] = em
    f["assets/e.png"] = make_png(8, 8)
    check.validate("demo", m, f, expected_part="seekbar")
    em["follow"] = "beat"
    expect_problem("follow", m, f, "seekbar.emitter.follow")
    em["follow"] = "music"
    em["area"] = "bar"
    check.validate("demo", m, f, expected_part="seekbar")
    em["area"] = "thumb"
    expect_problem("area", m, f, "seekbar.emitter.area")

    def vanishes(y: list, **extra) -> bool:
        em = {"size": [20, 8], "life": [2, 3], "velocity": {"x": [0, 0], "y": y}, **extra}
        return bool(check.seekbar_warnings({"track": {"kind": "flat"}, "emitter": em}))

    # 2 s at 38 dp/s is 76 dp: the 72 dp band and half an 8 dp particle.
    assert not vanishes([38, 50], area="bar", fade=False)
    assert not vanishes([-50, -38], area="bar", fade=False)
    assert vanishes([37, 50], area="bar", fade=False)
    assert vanishes([-50, -37], area="bar")
    assert vanishes([-50, 50], area="bar"), "some particles hardly move"
    assert not vanishes([37, 50], area="bar", fade=True)
    assert not vanishes([37, 50], fade=False)

    def warned(baseline: float, **thumb) -> bool:
        s = {"track": {"kind": "flat"}, "baseline": baseline,
             "thumb": {"size": [20, 20], "anchor": [0.5, 1], **thumb}}
        return bool(check.seekbar_warnings(s))

    # Bottom of the thumb on a line 70 dp down: still inside the band.
    assert not warned(0.97)
    assert warned(0.97, bob=[3, 2]), "bob pushes it below the band"
    # Level, the thumb ends at 71.2 dp; only its tilted corner leaves the band.
    assert not warned(0.85, anchor=[0.5, 0.5])
    assert warned(0.85, anchor=[0.5, 0.5], sway=[15, 2]), "sway swings a corner below the band"
    # Top of the thumb 1.6 dp under the top edge.
    assert not warned(0.3)
    assert warned(0.3, bounce=[3, 0.5]), "bounce lifts it above the band"
    # 20 dp tall on a line 14.4 dp down sticks out; the warning follows the larger end of grow.
    assert warned(0.2)
    assert not warned(0.2, grow=[0.5, 0.5])
    assert warned(0.2, grow=[0.5, 1])
    assert warned(0.2, grow=[1, 0.5])


def lyrics_skin(kind: str = "scene", tile=360, px=(504, 1080)) -> tuple[dict, dict[str, bytes]]:
    m, f = base_skin()
    del m["seekbar"]
    pv = f["preview/seekbar-light.webp"]
    m["preview"] = {"lyrics": "preview/lyrics.webp"}
    f = {"preview/lyrics.webp": pv}
    m["lyrics"] = {"kind": kind}
    if kind == "scene":
        # A list skin with pictures beside the lyrics.
        m["lyrics"] = {"kind": "list", "scene": {"rest": "assets/r.png", "played": "assets/p.png", "tileHeight": tile}}
        f["assets/r.png"] = make_png(*px)
        f["assets/p.png"] = make_png(*px)
    f["skin.json"] = json.dumps(m).encode("utf-8")
    return m, f


def test_lyrics_checks() -> None:
    def ok(m, f) -> None:
        assert check.validate("demo", m, f, expected_part="lyrics") == ["lyrics"]

    def fails(label: str, why: str, of: str = "scene", drop: str | None = None,
              skin: tuple | None = None, pics: dict | None = None, **keys) -> None:
        m, f = skin or lyrics_skin(of)
        m["lyrics"].update(keys)
        if pics is not None:
            m["lyrics"]["scene"].update(pics)
        if drop:
            where = m["lyrics"] if drop == "kind" else m["lyrics"]["scene"]
            del where[drop]
        try:
            check.validate("demo", m, f, expected_part="lyrics")
        except check.Problem as e:
            assert why in str(e), f"{label}: got {e}, expected {why!r}"
            return
        raise AssertionError(f"{label}: passed")

    for font in ("sans", "serif", "mono", "jetbrainsMono", "vt323", "xanhMono", "plexMono", "mplusCode", "alegreya", "itim"):
        m, f = lyrics_skin("chat")
        m["lyrics"].update(font=font, colors={"primary": "#2b4c8c", "secondary": "tertiary"})
        ok(m, f)
    m, f = lyrics_skin("route")
    m["lyrics"].update(colors={"primary": "#c2570c"}, align="center")
    ok(m, f)
    m, f = lyrics_skin()
    m["lyrics"]["scene"]["restTint"] = "onSurface"
    m["lyrics"].update(align="center", reveal="sweep", font="serif", colors={"primary": "#ff0000"},
                       dark={"colors": {"primary": "tertiary"}})
    ok(m, f)
    for tile, h in ((240, 720), (480, 1440)):
        ok(*lyrics_skin(tile=tile, px=(504, h)))
    ok(*lyrics_skin(px=(513, 1080)))

    for name in ("assets/f.ttf", "assets/f.WOFF2"):
        m, f = lyrics_skin("chat")
        f[name] = b"font"
        fails(name, "no font files", skin=(m, f))

    fails("unknown key", "lyrics.glow: does not go with lyrics.scene", glow=1)
    fails("unknown kind", "lyrics.kind", of="chat", kind="karaoke")
    for old in ("scene", "code"):
        fails(f"old kind {old}", "lyrics.kind", of="chat", kind=old)
    fails("kind list", "lyrics.kind", kind=[])
    fails("no kind", "lyrics.kind", of="chat", drop="kind")
    fails("font", "lyrics.font", font="Alegreya")
    fails("font list", "lyrics.font", font=[])
    fails("align", "lyrics.align", of="route", align="end")
    fails("align on chat", "lyrics.align: not a key", of="chat", align="start")
    fails("colors type", "lyrics.colors: must be an object", of="chat", colors="#000000")
    fails("colour value", "lyrics.colors.primary", of="chat", colors={"primary": "red"})
    fails("colour name", "lyrics.colors.current", of="chat", colors={"current": "#000000"})
    fails("route second colour", "lyrics.colors.secondary", of="route", colors={"secondary": "#000000"})
    fails("scene on chat", "lyrics.scene: not a key", of="chat", scene={})
    for key, value in (("statement", "{text}"), ("activeWord", {}), ("gap", "dots"), ("activeLine", "fill")):
        fails(f"scene + {key}", f"lyrics.{key}: does not go with lyrics.scene", **{key: value})
    fails("scene + type", "lyrics.reveal", reveal="type")
    fails("scene type", "lyrics.scene: must be an object", scene=1)
    fails("scene key", "lyrics.scene.drift: unknown key", pics={"drift": 1})
    fails("scene text colour", "lyrics.colors.text: unknown key", colors={"text": "#000000"})
    fails("scene dark ground", "lyrics.dark.colors.background: unknown key",
          dark={"colors": {"background": "#000000"}})
    fails("marker", "lyrics.marker: not a key", of="route", marker="assets/boat.png")
    fails("no rest", "lyrics.scene.rest", drop="rest")
    fails("no played", "lyrics.scene.played", drop="played")
    fails("missing picture", "lyrics.scene.played", pics={"played": "assets/nope.png"})
    fails("tint value", "lyrics.scene.restTint", pics={"restTint": "red"})
    fails("no height", "lyrics.scene.tileHeight", drop="tileHeight")
    fails("height type", "lyrics.scene.tileHeight", pics={"tileHeight": "360"})
    # Pictures of the right aspect, so only the range can reject them.
    fails("too short", "240..480", skin=lyrics_skin(tile=239, px=(504, 717)))
    fails("too tall", "240..480", skin=lyrics_skin(tile=481, px=(504, 1443)))
    fails("aspect", "not 168 x 360", skin=lyrics_skin(px=(515, 1080)))
    m, f = lyrics_skin()
    f["assets/p.png"] = make_png(504, 1077)
    fails("sizes differ", "but rest is 504x1080", skin=(m, f))
    m, f = lyrics_skin("chat")
    m["lyrics"] = []
    try:
        check.validate("demo", m, f, expected_part="lyrics")
    except check.Problem as e:
        assert "lyrics: must be an object" in str(e), e
    else:
        raise AssertionError("lyrics list passed")
    m, f = lyrics_skin("chat")
    f["preview/lyrics.webp"] = make_webp_vp8l(800, 400)
    fails("preview size", "800x400", skin=(m, f))
    m, f = lyrics_skin("chat")
    del m["preview"]["lyrics"], f["preview/lyrics.webp"]
    fails("no preview", "preview.lyrics: required", skin=(m, f))


def code_skin() -> tuple[dict, dict[str, bytes]]:
    """A typed list skin using every key, its colours readable on every ground."""
    m, f = lyrics_skin("chat")
    m["lyrics"] = {
        "kind": "list",
        "reveal": "type",
        "align": "start",
        "past": "hide",
        "upcoming": "hide",
        "font": "xanhMono",
        "statement": '{artist}.{fn}("{text}");',
        "comment": "// {text}",
        "functions": ["hát", "say2"],
        "numbers": False,
        "activeLine": "band",
        "caret": {"image": "assets/c.png"},
        "texture": "dots",
        "glow": 8,
        "pictures": ["assets/a.png"],
        "colors": {"background": ["#000000", "#101010"], "text": "#ffffff", "primary": "primary",
                   "artist": "#ffffff", "function": "#ffffff", "line": "#202020", "pattern": "#181818"},
        "dark": {"colors": {"comment": "#cccccc"}},
    }
    f["assets/c.png"] = make_png(96, 96)
    f["assets/a.png"] = make_png(8, 8)
    return m, f


def test_code_checks() -> None:
    def ok(**keys) -> None:
        m, f = code_skin()
        m["lyrics"].update(keys)
        check.validate("demo", m, f, expected_part="lyrics")

    def fails(label: str, why: str, files: dict | None = None, **keys) -> None:
        m, f = code_skin()
        m["lyrics"].update(keys)
        f.update(files or {})
        try:
            check.validate("demo", m, f, expected_part="lyrics")
        except check.Problem as e:
            assert why in str(e), f"{label}: got {e}, expected {why!r}"
            return
        raise AssertionError(f"{label}: passed")

    ok()
    ok(statement="x" * 32 + "{text}" + "y" * 10)
    ok(statement="{fn}{fn}{text}", comment="c" * 10 + "{text}", functions=["a" * 12] * 16)
    ok(pictures=["assets/a.png"] * 6)

    fails("unknown key", "lyrics.sing: not a key", sing=True)
    fails("statement type", "lyrics.statement: must be a string", statement=1)
    fails("no text", "{text} exactly once", statement="{fn}()")
    fails("two texts", "{text} exactly once", statement="{text}{text}")
    fails("statement cap", "at most 48", statement="{text}" + "y" * 43)
    fails("head cap", "32 characters before", statement="x" * 33 + "{text}")
    fails("stray brace", "no braces", statement="{ {text}")
    fails("braces across the words", "no braces", statement="{{text}artist}")
    fails("two artists", "{artist} at most once", statement="{artist}{artist}{text}")
    fails("three fn", "{fn} at most twice", statement="{fn}{fn}{fn}{text}")
    fails("direction char", "direction", statement="\u202e{text}")
    fails("right to left", "right-to-left", statement="\u05d0{text}")
    fails("surrogate", "control", statement="{text}\ud800")
    fails("padding", "whitespace", comment="{text} ")
    fails("comment cap", "at most 16", comment="c" * 11 + "{text}")
    for names in ([], "sing", ["a"] * 17, ["a" * 13], ["a b"], [""], [1], ["\u05e7"]):
        fails(f"functions {names!r}", "lyrics.functions", functions=names)
    fails("numbers", "lyrics.numbers", numbers="no")
    fails("activeLine", "lyrics.activeLine", activeLine="box")
    fails("texture", "lyrics.texture", texture="glow")
    for glow in (-1, 9, True):
        fails(f"glow {glow}", "lyrics.glow", glow=glow)
    fails("caret name", "lyrics.caret", caret="art")
    fails("caret keys", "lyrics.caret", caret={"image": "assets/c.png", "size": 2})
    fails("caret missing", "not in the package", caret={"image": "assets/no.png"})
    fails("caret side", "at most 96", files={"assets/c.png": make_png(97, 8)})
    fails("picture side", "at most 96", files={"assets/a.png": make_png(8, 97)})
    fails("picture path", "lyrics.pictures.image", pictures=["a.png"])
    fails("too many pictures", "at most 6", pictures=["assets/a.png"] * 7)

    black = {"background": "#000000"}
    for key, value in (("background", "#000000"), ("secondary", "#ffffff"), ("accent", "#ffffff")):
        fails(f"flat dark {key}", f"lyrics.dark.{key}: unknown key", dark={key: value})
    for key in ("secondary", "accent"):
        fails(f"old colour {key}", f"lyrics.colors.{key}: unknown key", colors=black | {key: "#ffffff"}, dark={})
    ok(colors={"primary": "#ff0000"}, dark={})
    ok(colors={"primary": "#000000"}, dark={})
    fails("primary with text", "lyrics.colors.background: required",
          colors={"primary": "#ff0000", "text": "#ffffff"}, dark={})
    ok(colors={"primary": "#ffffff"}, dark={"colors": black})
    fails("colors type", "lyrics.colors: must be an object", colors="#000000", dark={})
    fails("dark type", "lyrics.dark: must be an object", dark=3)
    fails("colour key", "lyrics.colors.current", colors=black | {"current": "#ffffff"})
    fails("dark colour key", "lyrics.dark.colors.current", dark={"colors": {"current": "#ffffff"}})
    fails("no background", "lyrics.colors.background: required", colors={"text": "#ffffff"}, dark={})
    fails("dark alone", "lyrics.dark.colors.background: required", colors={}, dark={"colors": {"text": "#ffffff"}})
    for bg in ([], ["#000000"] * 4):
        fails(f"stops {len(bg)}", "1 to 3", colors={"background": bg}, dark={})
    fails("background role", "#rrggbb", colors={"background": "primary"}, dark={})
    for key in ("text", "line", "pattern"):
        fails(f"{key} role", f"lyrics.colors.{key}", colors=black | {key: "primary"}, dark={})
    fails("side value", "lyrics.colors.code", colors=black | {"code": "red"}, dark={})

    # On black: #757575 reads 4.56:1, #747474 4.49:1; #5a5a5a 3.03:1, #595959 2.98:1.
    for key, good, poor in (("text", "#757575", "#747474"), ("comment", "#757575", "#747474"),
                            ("primary", "#5a5a5a", "#595959"), ("artist", "#5a5a5a", "#595959"),
                            ("function", "#5a5a5a", "#595959"), ("code", "#5a5a5a", "#595959"),
                            ):
        ok(colors=black | {key: good}, dark={})
        fails(f"{key} contrast", f"lyrics.colors.{key}: contrast", colors=black | {key: poor}, dark={})
    ok(colors=black, dark={})
    # No ink reads on both ends, and black on neither midpoint.
    fails("no ink", "neither black nor white", colors={"background": ["#000000", "#ffffff"]}, dark={})
    fails("between stops", "lyrics.colors.text", colors={"background": ["#ff0000", "#0080ff"], "text": "#000000"}, dark={})
    fails("dark contrast", "lyrics.dark.colors.text", dark={"colors": {"text": "#111111"}})

    # A light line under the sung words: everything but the primary is read on it, the side colours
    # not under a marker.
    lit = black | {"text": "#ffffff", "line": "#777777"}
    fails("text on line", "lyrics.colors.text", colors=lit, dark={})
    lit = black | {"text": "#ffffff", "line": "#555555", "code": "#808080"}
    fails("side on line", "lyrics.colors.code", colors=lit, dark={})
    ok(colors=lit, dark={}, activeLine="marker")
    ok(colors=black | {"line": "#555555", "primary": "#5a5a5a"}, dark={})
    # Without a mark nothing is drawn in the line's colour.
    ok(colors=black | {"text": "#ffffff", "line": "#777777"}, dark={}, activeLine="none")
    # The texture's colour is a ground too, at its density; guides stand beside the words.
    dotted = black | {"text": "#ffffff", "pattern": "#999999"}
    fails("text on pattern", "lyrics.colors.text", colors=dotted, dark={})
    ok(colors=dotted, dark={}, texture="guides")
    fails("halo density", "lyrics.colors.text", colors=dotted | {"pattern": "#ffffff", "text": "#999999"}, dark={}, texture="halo")
    ok(colors=dotted, dark={}, texture="halo")


def list_skin(**keys) -> tuple[dict, dict[str, bytes]]:
    m, f = lyrics_skin("chat")
    m["lyrics"] = {"kind": "list", **keys}
    return m, f


def test_list_checks() -> None:
    def ok(**keys) -> None:
        check.validate("demo", *list_skin(**keys), expected_part="lyrics")

    def fails(why: str, **keys) -> None:
        try:
            ok(**keys)
        except check.Problem as e:
            assert why in str(e), f"got {e}, expected {why!r}"
            return
        raise AssertionError(f"passed, expected {why!r}: {keys}")

    ok()
    ok(align="center", reveal="sweep", past="hide", upcoming="hide", gap="dots", activeLine="marker",
       texture="halo", glow=8, font="itim")
    ok(activeLine="fade")
    fails("lyrics.colors.background", colors={"background": "#ffffff\n"})
    for key in ("reveal", "past", "upcoming", "gap", "activeLine", "texture", "align"):
        fails(f"lyrics.{key}: must be one of", **{key: "wave"})
        fails(f"lyrics.{key}: must be one of", **{key: []})
    # The bouncing ball.
    ok(reveal="bounce")
    ok(reveal="bounce", ball="dot", gap="dots", align="center")
    for reveal in ({}, {"reveal": "sweep"}, {"reveal": "type"}):
        fails('lyrics.ball: needs "reveal": "bounce"', ball="dot", **reveal)
    for ball in ("square", {}, {"image": "assets/b.png", "size": 2}, []):
        fails("lyrics.ball: must be", reveal="bounce", ball=ball)
    for side in (96, 97):
        m, f = list_skin(reveal="bounce", ball={"image": "assets/b.png"})
        f["assets/b.png"] = make_png(side, side)
        try:
            check.validate("demo", m, f, expected_part="lyrics")
            assert side == 96, "a 97 px ball passed"
        except check.Problem as e:
            assert side == 97 and "lyrics.ball.image" in str(e), e
    for key, value in (("statement", "{text}"), ("caret", "bar")):
        fails(f'lyrics.{key}: needs "reveal": "type"', reveal="bounce", **{key: value})
    # The ball crosses the sung line: `primary` must read on it too.
    crossed = {"background": "#000000", "line": "#444444", "primary": "#666666"}
    ok(colors=crossed)
    fails("lyrics.colors.primary", reveal="bounce", colors=crossed)
    ok(reveal="bounce", colors=crossed, activeLine="none")
    fails("lyrics.colors.primary", reveal="bounce", colors=crossed, activeLine="marker")
    fails("lyrics.secondary: not a key", secondary="#000000")

    # Keys that need typed words, and those that do not go with them.
    for key, value in (("statement", "{text}"), ("functions", ["a"]), ("comment", "{text}"),
                       ("numbers", True), ("caret", "bar"), ("pictures", [])):
        fails(f'lyrics.{key}: needs "reveal": "type"', **{key: value})
    for texture in ("ruled", "guides"):
        ok(reveal="type", texture=texture)
        fails(f'lyrics.texture: {texture} needs', texture=texture)
    black = {"background": "#000000"}
    for key in ("artist", "function", "code"):
        ok(reveal="type", colors=black | {key: "#ffffff"})
        fails(f"lyrics.colors.{key}: needs", colors=black | {key: "#ffffff"})
        fails(f"lyrics.dark.colors.{key}: needs", colors=black, dark={"colors": {key: "#ffffff"}})
    fails("lyrics.align: center does not go", reveal="type", align="center")
    fails("lyrics.gap: does not go", reveal="type", gap="notes")

    # The word being sung.
    ok(activeWord={})
    ok(activeWord={"color": "#0a1440", "mark": "pill", "markColor": "#ffd54a"})
    fails("lyrics.activeWord: must be an object", activeWord="pill")
    fails("lyrics.activeWord.size: unknown key", activeWord={"size": 2})
    fails("lyrics.activeWord.mark", activeWord={"mark": "wave"})
    fails("lyrics.activeWord.color", activeWord={"color": "red"})
    fails("lyrics.activeWord.markColor", activeWord={"mark": "pill", "markColor": "red"})
    for mark in ({}, {"mark": "none"}):
        fails("lyrics.activeWord.markColor: needs a mark", activeWord=mark | {"markColor": "#ffffff"})
    # #757575 reads 4.56:1 on black, #747474 4.49:1.
    pill = {"mark": "pill", "markColor": "#000000"}
    ok(activeWord=pill | {"color": "#757575"})
    fails("lyrics.activeWord.markColor: color does not read", activeWord=pill | {"color": "#747474"})
    accent = {"primary": "#000000"}
    ok(colors=accent, activeWord={"mark": "pill", "color": "#757575"})
    fails("lyrics.activeWord.color", colors=accent, activeWord={"mark": "pill", "color": "#747474"})
    # A pill of an accent not known here is left to the app; so are letters on the cover.
    ok(activeWord={"mark": "pill", "color": "#747474"})
    ok(activeWord={"color": "#000000"})
    # On a ground of the skin's own: the letters need 4.5:1 and a rule 3:1, the sung line included.
    ok(colors=black, activeWord={"color": "#757575"})
    fails("lyrics.activeWord.color", colors=black, activeWord={"color": "#747474"})
    fails("lyrics.activeWord.color", colors=black | {"line": "#222222"}, activeWord={"color": "#757575"})
    ok(colors=black | {"line": "#222222"}, activeWord={"color": "#757575"}, activeLine="none")
    ok(colors=black, activeWord={"mark": "underline", "markColor": "#5a5a5a"})
    fails("lyrics.activeWord.markColor", colors=black, activeWord={"mark": "underline", "markColor": "#595959"})
    # The dark theme is held to it too.
    fails("lyrics.activeWord.color", colors={"background": "#ffffff"},
          dark={"colors": {"background": "#000000"}}, activeWord={"color": "#000000"})


def dialog_skin() -> tuple[dict, dict[str, bytes]]:
    """A dialog skin using every key."""
    m, f = lyrics_skin("chat")
    colours = {"background": "#101010", "text": "#ffffff", "primary": "#ffffff", "secondary": "tertiary"}
    m["lyrics"] = {
        "kind": "dialog",
        "font": "alegreya",
        "corners": "square",
        "colors": colours,
        "dark": {"colors": {"background": "#000000"}, "frame": {"image": "assets/fd.png"},
                 "scene": [{"image": "assets/sd.png"}]},
        "frame": {"image": "assets/f.png", "slice": 18, "edge": "repeat", "inset": 2},
        "mark": {"image": "assets/m.png", "bob": [3, 1.8], "spin": False},
        "portrait": {"place": "stand", "shape": "arch", "cells": 16, "duotone": ["#000000", "#ffffff"], "hard": True},
        "scene": [{"image": "assets/s.png", "drift": 8, "pixelated": True}, {"image": "assets/s.png", "drift": -8}],
    }
    for name, size in (("f", (384, 384)), ("fd", (73, 73)), ("m", (96, 96)), ("s", (1440, 1560)), ("sd", (8, 8))):
        f[f"assets/{name}.png"] = make_png(*size)
    return m, f


def test_dialog_checks() -> None:
    def run(edit) -> None:
        m, f = dialog_skin()
        edit(m["lyrics"], f)
        check.validate("demo", m, f, expected_part="lyrics")

    def fails(why: str, edit) -> None:
        try:
            run(edit)
        except check.Problem as e:
            assert why in str(e), f"got {e}, expected {why!r}"
            return
        raise AssertionError(f"passed, expected {why!r}")

    def put(path: str, value):
        def edit(lyrics, _f) -> None:
            *parents, last = path.split(".")
            for key in parents:
                lyrics = lyrics[int(key) if isinstance(lyrics, list) else key]
            lyrics[last] = value
        return edit

    def picture(name: str, w: int, h: int):
        return lambda _l, f: f.update({f"assets/{name}.png": make_png(w, h)})

    run(lambda *_: None)
    # A middle grey: no ink reads over every scene, so only the box counts.
    run(lambda l, _f: (l["dark"].pop("colors"), l.update(colors={"background": "#777777", "text": "#000000"})))
    # Colours for the dark theme alone.
    run(lambda l, _f: l.pop("colors"))
    for key in ("frame", "mark", "portrait", "scene", "colors"):
        def drop(lyrics, f, key=key) -> None:
            del lyrics[key], lyrics["dark"]
            for name in [n for n in f if n.startswith("assets/")]:
                used = json.dumps(lyrics)
                if name not in used:
                    del f[name]
        run(drop)

    for why, path, value in (
        ("lyrics.statement: not a key", "statement", "{text}"),
        ("lyrics.dark: must be an object", "dark", 1),
        ("lyrics.dark.background: unknown key", "dark.background", "#000000"),
        ("lyrics.colors: must be an object", "colors", 1),
        ("lyrics.colors.line: unknown key", "colors.line", "#000000"),
        ("lyrics.colors.background: required", "colors", {"text": "#ffffff"}),
        ("lyrics.colors.background: 'red'", "colors.background", "red"),
        ("lyrics.colors.text: 'primary'", "colors.text", "primary"),
        ("lyrics.colors.text: contrast", "colors.text", "#333333"),
        # Reads on the box, not on a row over a white scene.
        ("lyrics.colors.text: contrast", "colors", {"background": "#000000", "text": "#808080"}),
        ("lyrics.colors.primary: 'red'", "colors.primary", "red"),
        ("lyrics.colors.primary: contrast", "colors.primary", "#333333"),
        ("lyrics.colors.secondary: contrast", "colors.secondary", "#333333"),
        # Fine on its own ground, too dim once laid over the light colours.
        ("lyrics.dark.colors.text: contrast", "dark.colors", {"background": "#ffffff"}),
        ("lyrics.dark.colors.line: unknown key", "dark.colors.line", "#000000"),
        ("lyrics.frame: must be an object", "frame", "assets/f.png"),
        ("lyrics.frame.fill: unknown key", "frame.fill", True),
        ("lyrics.frame.slice: number", "frame.slice", 7),
        ("lyrics.frame.slice: number", "frame.slice", 41),
        ("lyrics.frame.inset: number", "frame.inset", 17),
        ("lyrics.frame.edge", "frame.edge", "mirror"),
        ("lyrics.frame.image", "frame.image", "../f.png"),
        ("lyrics.dark.frame.slice: unknown key", "dark.frame.slice", 18),
        ("lyrics.mark: must be an object", "mark", "assets/m.png"),
        ("lyrics.mark.turn: unknown key", "mark.turn", True),
        ("lyrics.mark.bob", "mark.bob", 3),
        ("lyrics.mark.bob: number 0..6", "mark.bob", [7, 2]),
        ("lyrics.mark.bob: number 1..8", "mark.bob", [3, 0.5]),
        ("lyrics.mark.spin", "mark.spin", 1),
        ("lyrics.portrait: must be an object", "portrait", []),
        ("lyrics.portrait.image: unknown key", "portrait.image", "assets/m.png"),
        ("lyrics.portrait.place", "portrait.place", "left"),
        ("lyrics.portrait.shape", "portrait.shape", "star"),
        ("lyrics.portrait.cells", "portrait.cells", 7),
        ("lyrics.portrait.cells", "portrait.cells", 49),
        ("lyrics.portrait.cells", "portrait.cells", 16.0),
        ("lyrics.portrait.duotone: [dark, light]", "portrait.duotone", ["#000000"]),
        ("lyrics.portrait.duotone: 'red'", "portrait.duotone", ["red", "#ffffff"]),
        ("lyrics.portrait.hard", "portrait.hard", 1),
        ("lyrics.corners", "corners", "soft"),
        ("lyrics.corners", "corners", True),
        ("lyrics.scene: a list", "scene", {}),
        ("lyrics.scene: a list", "scene", [{"image": "assets/s.png"}] * 3),
        ("lyrics.scene: a list", "scene", []),
        ("lyrics.scene.speed: unknown key", "scene.0.speed", 1),
        ("lyrics.scene.drift", "scene.0.drift", 9),
        ("lyrics.scene.pixelated", "scene.0.pixelated", 1),
        ("lyrics.dark.scene: a list", "dark.scene", [{"image": "assets/sd.png"}] * 3),
        ("lyrics.dark.scene.drift: unknown key", "dark.scene.0.drift", 1),
    ):
        fails(why, put(path, value))

    fails("lyrics.dark.colors.background: required",
          lambda l, _f: l.update(colors={}, dark={"colors": {"text": "#ffffff"}}))
    fails("lyrics.dark.frame: needs lyrics.frame", lambda l, _f: l.pop("frame"))
    fails("lyrics.frame.image: assets/f.png is 385x384", picture("f", 385, 384))
    fails("lyrics.dark.frame.image: assets/fd.png is 8x385", picture("fd", 8, 385))
    # 18 dp of slice is 36 px at each end.
    fails("lyrics.frame.image: slice 18", picture("f", 72, 200))
    fails("lyrics.dark.frame.image: slice 18", picture("fd", 200, 72))
    fails("lyrics.mark.image: assets/m.png is 97x96", picture("m", 97, 96))
    fails("lyrics.scene.image: assets/s.png is 1441x1560", picture("s", 1441, 1560))
    fails("lyrics.scene.image: assets/s.png is 1440x1561", picture("s", 1440, 1561))
    fails("lyrics.dark.scene.image: assets/sd.png is 1441x8", picture("sd", 1441, 8))


def test_dialog_scene_seams() -> None:
    """A layer is repeated across: its right edge has to run on into its left edge."""
    try:
        from PIL import Image
    except ImportError:
        print("SKIPPED test_dialog_scene_seams: needs Pillow")
        return
    for manifest in sorted((check.SRC_DIR / "lyrics").glob("*/skin.json")):
        lyrics = json.loads(manifest.read_text(encoding="utf-8"))["lyrics"]
        if lyrics["kind"] != "dialog":
            continue
        for layer in lyrics.get("scene", []) + lyrics.get("dark", {}).get("scene", []):
            im = Image.open(manifest.parent / layer["image"]).convert("RGBA").convert("RGBa")
            w, h = im.size
            data = im.tobytes()
            columns = [b"".join(data[i:i + 4] for i in range(x * 4, len(data), w * 4)) for x in range(w)]

            def step(a: int, b: int) -> float:
                return sum(abs(p - q) for p, q in zip(columns[a], columns[b])) / (h * 4)

            inner = max(step(x, x + 1) for x in range(w - 1))
            assert step(w - 1, 0) <= inner, f"{manifest.parent.name}/{layer['image']}: the edges do not join"
    # Edges of one colour still show a crease when the light turns sharply there: it has to lie level.
    px = Image.open(check.SRC_DIR / "lyrics/puppet/assets/stage.webp").convert("RGB").load()
    for edge, inside in ((0, 48), (1439, 1391)):
        slopes = sorted(abs(px[edge, y][1] - px[inside, y][1]) for y in range(150, 900))
        assert slopes[len(slopes) // 2] <= 2, f"stage.webp: the light is not level at column {edge}"


def test_deterministic_build() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        skin_dir = root / "src" / "seekbar" / "demo"
        (skin_dir / "preview").mkdir(parents=True)
        (skin_dir / "assets").mkdir(parents=True)

        m, f = base_skin()
        m["seekbar"]["thumb"] = {"image": "assets/t.png", "size": [16, 16]}
        (skin_dir / "skin.json").write_text(json.dumps(m, indent=2) + "\n", encoding="utf-8")
        (skin_dir / "preview" / "seekbar-light.webp").write_bytes(f["preview/seekbar-light.webp"])
        (skin_dir / "preview" / "seekbar-dark.webp").write_bytes(f["preview/seekbar-dark.webp"])
        (skin_dir / "assets" / "t.png").write_bytes(make_png(16, 16))

        build.build_all(root, quiet=True)
        zip1 = (root / "dist" / "demo" / "skin.zip").read_bytes()
        cat1 = (root / "skins.json").read_bytes()

        with zipfile.ZipFile(io.BytesIO(zip1)) as z:
            infos = z.infolist()
            names = [info.filename for info in infos]
            assert names, "skin.zip has no entries"
            assert names == sorted(names), f"skin.zip entries not sorted: {names}"
            for info in infos:
                assert info.date_time == (2026, 1, 1, 0, 0, 0), (
                    f"{info.filename} has date_time {info.date_time}, expected (2026, 1, 1, 0, 0, 0)"
                )

        # Touch mtime and wait briefly, then rebuild: bytes must be identical.
        time.sleep(0.05)
        (skin_dir / "skin.json").touch()
        build.build_all(root, quiet=True)
        zip2 = (root / "dist" / "demo" / "skin.zip").read_bytes()
        cat2 = (root / "skins.json").read_bytes()

        assert zip1 == zip2, "building twice produced different skin.zip bytes"
        assert cat1 == cat2, "building twice produced different skins.json bytes"

        cat = json.loads(cat1.decode("utf-8"))
        assert cat["metadata"] == {"name": "Hilody skin", "author": "hilody"}
        assert cat["data"] == []
        assert len(cat["skins"]) == 1
        entry = cat["skins"][0]
        assert entry["id"] == "demo"
        assert entry["parts"] == ["seekbar"]
        assert entry["size"] == len(zip1)
        assert entry["preview"]["seekbar"]["light"] == "dist/demo/seekbar-light.webp"
        assert entry["preview"]["seekbar"]["dark"] == "dist/demo/seekbar-dark.webp"


def test_single_preview_build() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        skin_dir = root / "src" / "seekbar" / "mono"
        (skin_dir / "preview").mkdir(parents=True)

        m, f = base_skin()
        m["id"] = "mono"
        m["preview"]["seekbar"] = "preview/seekbar.webp"
        (skin_dir / "skin.json").write_text(json.dumps(m, indent=2) + "\n", encoding="utf-8")
        (skin_dir / "preview" / "seekbar.webp").write_bytes(f["preview/seekbar-light.webp"])

        cat = build.build_all(root, quiet=True)
        assert len(cat["skins"]) == 1
        entry = cat["skins"][0]
        assert entry["preview"]["seekbar"] == {
            "light": "dist/mono/seekbar.webp",
            "dark": "dist/mono/seekbar.webp",
        }
        assert (root / "dist" / "mono" / "seekbar.webp").is_file()
        assert not (root / "dist" / "mono" / "seekbar-light.webp").exists()
        assert not (root / "dist" / "mono" / "seekbar-dark.webp").exists()


def test_cli_wrong_type_no_traceback() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        skin_dir = root / "src" / "seekbar" / "demo"
        (skin_dir / "preview").mkdir(parents=True)

        m, f = base_skin()
        m["seekbar"]["track"] = {"kind": []}
        (skin_dir / "skin.json").write_text(json.dumps(m, indent=2) + "\n", encoding="utf-8")
        (skin_dir / "preview" / "seekbar-light.webp").write_bytes(f["preview/seekbar-light.webp"])
        (skin_dir / "preview" / "seekbar-dark.webp").write_bytes(f["preview/seekbar-dark.webp"])

        proc = subprocess.run(
            [sys.executable, str(TOOLS / "check.py"), str(root / "src")],
            capture_output=True,
            text=True,
        )
        assert proc.returncode != 0, "expected non-zero exit code for kind: []"
        assert "Traceback" not in proc.stderr and "Traceback" not in proc.stdout, (
            f"unexpected Python traceback:\n{proc.stderr}"
        )
        assert "seekbar.track.kind" in proc.stderr, f"expected clear error line, got: {proc.stderr!r}"


def _write_skin(
    root: pathlib.Path, skin_id: str, manifest: dict, files: dict[str, bytes], part: str = "seekbar"
) -> None:
    skin_dir = root / "src" / part / skin_id
    for rel, data in files.items():
        target = skin_dir / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    (skin_dir / "skin.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


def _write_stub_readmes(root: pathlib.Path) -> None:
    root.mkdir(parents=True, exist_ok=True)
    stub = (
        "# test\n\n"
        f"{build.GALLERY_START}\n"
        f"{build.GALLERY_END}\n"
    )
    (root / "README.md").write_text(stub, encoding="utf-8", newline="\n")
    (root / "README.vi.md").write_text(stub, encoding="utf-8", newline="\n")


def _expect_sync_error(label: str, root: pathlib.Path, expected_substr: str) -> None:
    try:
        build.check_readmes_in_sync(root)
    except ValueError as e:
        assert expected_substr in str(e), f"{label}: got {e!r}, expected {expected_substr!r}"
        return
    raise AssertionError(f"{label}: expected sync error containing {expected_substr!r}, but passed")


def test_repo_readmes_in_sync() -> None:
    build.check_readmes_in_sync(build.ROOT)


def test_readme_gallery_sync_and_drift() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        _write_stub_readmes(root)

        m1, f1 = base_skin()
        _write_skin(root, "demo", m1, f1)

        build.build_all(root, quiet=True)
        build.check_readmes_in_sync(root)

        en_readme = (root / "README.md").read_text(encoding="utf-8")
        vi_readme = (root / "README.vi.md").read_text(encoding="utf-8")
        assert "| Light | Dark | Skin | Description | Version | Download |" in en_readme
        assert "| Sáng | Tối | Skin | Mô tả | Phiên bản | Tải gói |" in vi_readme
        assert 'src="dist/demo/seekbar-light.webp"' in en_readme
        assert 'src="dist/demo/seekbar-dark.webp"' in en_readme
        assert f'width="{build.GALLERY_IMG_WIDTH}"' in en_readme
        assert "[skin.zip](dist/demo/skin.zip)" in en_readme
        assert "[skin.zip](dist/demo/skin.zip)" in vi_readme

        # Adding a skin without rebuilding must fail the sync check.
        m2, f2 = base_skin()
        m2["id"] = "extra"
        m2["name"] = "Extra"
        m2["description"] = "Second test skin."
        _write_skin(root, "extra", m2, f2)
        _expect_sync_error("added skin without rebuild", root, "out of sync")

        # Rebuilding restores sync.
        build.build_all(root, quiet=True)
        build.check_readmes_in_sync(root)

        # Drifting README gallery (e.g. stale README.md) must fail the sync check.
        drifted = (root / "README.md").read_text(encoding="utf-8").replace("Second test skin.", "Stale text.")
        (root / "README.md").write_text(drifted, encoding="utf-8", newline="\n")
        _expect_sync_error("stale README.md gallery", root, "README.md gallery is out of sync")

        # Deleting a referenced gallery preview image must fail the sync check.
        build.build_all(root, quiet=True)
        (root / "dist" / "extra" / "seekbar-dark.webp").unlink()
        _expect_sync_error("missing gallery image", root, "does not exist")

        # Rebuilding restores the image and passes again.
        build.build_all(root, quiet=True)
        build.check_readmes_in_sync(root)


def _two_part_skin() -> tuple[dict, dict[str, bytes]]:
    m, f = scene_skin()
    lm, lf = lyrics_skin()
    m["id"] = "duo"
    m["lyrics"] = lm["lyrics"] | {"scene": lm["lyrics"]["scene"] | {"rest": "assets/lr.png", "played": "assets/lp.png"}}
    m["preview"]["lyrics"] = {"light": "preview/lyrics-light.webp", "dark": "preview/lyrics-dark.webp"}
    f["preview/lyrics-light.webp"] = _make_tagged_webp(800, 320, b"LYRICS_L")
    f["preview/lyrics-dark.webp"] = _make_tagged_webp(800, 320, b"LYRICS_D")
    f["assets/lr.png"] = lf["assets/r.png"]
    f["assets/lp.png"] = lf["assets/p.png"]
    del f["skin.json"]
    return m, f


def test_two_part_build() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        _write_stub_readmes(root)
        _write_skin(root, "duo", *_two_part_skin())
        m, f = lyrics_skin("chat")
        m["id"] = "words"
        _write_skin(root, "words", m, {"preview/lyrics.webp": f["preview/lyrics.webp"]}, part="lyrics")

        duo, words = build.build_all(root, quiet=True)["skins"]
        assert duo["parts"] == ["seekbar", "lyrics"] and words["parts"] == ["lyrics"]
        for part in duo["parts"]:
            for mode in ("light", "dark"):
                assert duo["preview"][part][mode] == f"dist/duo/{part}-{mode}.webp"
                assert (root / duo["preview"][part][mode]).is_file()
        assert b"LYRICS_D" in (root / "dist/duo/lyrics-dark.webp").read_bytes()
        assert duo["size"] < check.MIB
        build.check_readmes_in_sync(root)

        for name, seek, lyrics in (
            ("README.md", "Seek bar", "Lyrics"),
            ("README.vi.md", "Thanh tua", "Lời bài hát"),
        ):
            gallery = build.extract_gallery_block((root / name).read_text(encoding="utf-8"))
            first, second = gallery.split(f"### {lyrics}")
            assert f"### {seek}" in first and "seekbar-light" in first and "lyrics-" not in first
            assert "`words`" not in first
            assert 'src="dist/duo/lyrics-light.webp"' in second and "seekbar-" not in second
            assert 'src="dist/words/lyrics.webp"' in second


def test_published_seekbar_skins_unchanged() -> None:
    """A skin with only a seek bar builds to the bytes and catalog entry already published."""
    catalog = json.loads((build.ROOT / "skins.json").read_text(encoding="utf-8"))
    published = {s["id"]: s for s in catalog["skins"]}
    seen = 0
    with tempfile.TemporaryDirectory() as tmp:
        out = pathlib.Path(tmp)
        for skin_dir, manifest, parts in check.check_all(build.ROOT / "src", quiet=True):
            if parts != ["seekbar"]:
                continue
            seen += 1
            entry = build.build_one(skin_dir, manifest, parts, out)
            assert entry == published[entry["id"]], f"{entry['id']}: catalog entry changed"
            for file in (out / entry["id"]).iterdir():
                committed = build.ROOT / "dist" / entry["id"] / file.name
                assert file.read_bytes() == committed.read_bytes(), f"{entry['id']}/{file.name} changed"
    assert seen >= 30, seen


def test_readme_gallery_single_preview_and_escaping() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        _write_stub_readmes(root)

        m, f = base_skin()
        pv = f["preview/seekbar-light.webp"]
        m["id"] = "mono"
        m["name"] = 'A | "B" <C>'
        m["description"] = "Desc | <tag>"
        m["preview"]["seekbar"] = "preview/seekbar.webp"
        files = {
            "skin.json": json.dumps(m).encode("utf-8"),
            "preview/seekbar.webp": pv,
        }
        _write_skin(root, "mono", m, files)

        build.build_all(root, quiet=True)
        build.check_readmes_in_sync(root)

        en_gallery = build.extract_gallery_block((root / "README.md").read_text(encoding="utf-8"))
        assert en_gallery.count('src="dist/mono/seekbar.webp"') == 2
        assert "**A &#124; \"B\" &lt;C&gt;**<br>`mono`" in en_gallery
        assert "Desc &#124; &lt;tag&gt;" in en_gallery
        assert 'alt="A &#124; &quot;B&quot; &lt;C&gt; (light)"' in en_gallery


def _make_tagged_png(w: int, h: int, tag: bytes, pad: int = 0) -> bytes:
    payload = tag + (b"\0" * pad)
    extra = struct.pack(">I", len(payload)) + b"tEXt" + payload + b"\0\0\0\0"
    return make_png(w, h, extra=extra)


def _make_tagged_webp(w: int, h: int, tag: bytes, pad: int = 0) -> bytes:
    bits = ((w - 1) & 0x3FFF) | (((h - 1) & 0x3FFF) << 14)
    body = b"\x2f" + struct.pack("<I", bits) + tag + (b"\0" * (16 + pad))
    return b"RIFF" + struct.pack("<I", 4 + 8 + len(body)) + b"WEBPVP8L" + struct.pack("<I", len(body)) + body


def _snapshot_tree(root: pathlib.Path) -> dict[str, bytes]:
    return {
        p.relative_to(root).as_posix(): p.read_bytes()
        for p in sorted(root.rglob("*"))
        if p.is_file()
    }


def test_render_previews_light_dark_and_version_preserved() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        base = pathlib.Path(tmp)
        root = base / "repo"
        app_dir = base / "app"
        app_dir.mkdir(parents=True)
        _write_stub_readmes(root)

        m_webp, f_webp = base_skin()
        m_webp["id"] = "demo"
        m_webp["version"] = 7
        _write_skin(root, "demo", m_webp, f_webp)

        m_png, _ = base_skin()
        m_png["id"] = "pngskin"
        m_png["version"] = 4
        m_png["preview"]["seekbar"] = {
            "light": "preview/custom-l.png",
            "dark": "preview/custom-d.png",
        }
        f_png = {
            "preview/custom-l.png": make_png(800, 320),
            "preview/custom-d.png": make_png(800, 320),
        }
        _write_skin(root, "pngskin", m_png, f_png)

        orig_demo_manifest = (root / "src" / "seekbar" / "demo" / "skin.json").read_bytes()
        orig_png_manifest = (root / "src" / "seekbar" / "pngskin" / "skin.json").read_bytes()

        rendered_pngs = {
            ("demo", "light"): _make_tagged_png(800, 320, b"DEMO_LIGHT"),
            ("demo", "dark"): _make_tagged_png(800, 320, b"DEMO_DARK"),
            ("pngskin", "light"): _make_tagged_png(800, 320, b"PNG_LIGHT"),
            ("pngskin", "dark"): _make_tagged_png(800, 320, b"PNG_DARK"),
        }
        seen_zips: list[str] = []
        webp_calls: list[tuple[str, int]] = []

        def fake_render(app: pathlib.Path, zips: list[pathlib.Path], out: pathlib.Path) -> None:
            assert app == app_dir.resolve()
            for z in zips:
                assert z.is_file(), f"missing built zip: {z}"
                sid = z.parent.name
                seen_zips.append(sid)
                d = out / sid
                d.mkdir(parents=True, exist_ok=True)
                (d / "seekbar-light.png").write_bytes(rendered_pngs[(sid, "light")])
                (d / "seekbar-dark.png").write_bytes(rendered_pngs[(sid, "dark")])

        def fake_cwebp(src_png: pathlib.Path, dst_webp: pathlib.Path, q: int) -> None:
            webp_calls.append((f"{src_png.parent.name}/{src_png.name}", q))
            raw = src_png.read_bytes()
            tag = b"DEMO_LIGHT" if b"DEMO_LIGHT" in raw else b"DEMO_DARK"
            dst_webp.write_bytes(_make_tagged_webp(800, 320, tag + f"_q{q}".encode()))

        summary = render_previews.render_previews(
            app_dir,
            root=root,
            quiet=True,
            render_fn=fake_render,
            webp_converter=fake_cwebp,
            commit_fn=lambda _: "111122223333444455556666777788889999aaaa",
        )

        assert seen_zips == ["demo", "pngskin"]
        assert webp_calls == [
            ("demo/seekbar-light.png", 90),
            ("demo/seekbar-dark.png", 90),
        ]

        demo_light = (root / "src" / "seekbar" / "demo" / "preview" / "seekbar-light.webp").read_bytes()
        demo_dark = (root / "src" / "seekbar" / "demo" / "preview" / "seekbar-dark.webp").read_bytes()
        assert b"DEMO_LIGHT_q90" in demo_light and b"DEMO_DARK" not in demo_light
        assert b"DEMO_DARK_q90" in demo_dark and b"DEMO_LIGHT" not in demo_dark

        png_light = (root / "src" / "seekbar" / "pngskin" / "preview" / "custom-l.png").read_bytes()
        png_dark = (root / "src" / "seekbar" / "pngskin" / "preview" / "custom-d.png").read_bytes()
        assert png_light == rendered_pngs[("pngskin", "light")]
        assert png_dark == rendered_pngs[("pngskin", "dark")]

        # skin.json and version must never change.
        assert (root / "src" / "seekbar" / "demo" / "skin.json").read_bytes() == orig_demo_manifest
        assert (root / "src" / "seekbar" / "pngskin" / "skin.json").read_bytes() == orig_png_manifest
        assert json.loads(orig_demo_manifest)["version"] == 7
        assert json.loads(orig_png_manifest)["version"] == 4

        # Second build synced dist/, skins.json, and README galleries.
        assert (root / "dist" / "demo" / "seekbar-light.webp").read_bytes() == demo_light
        assert (root / "dist" / "pngskin" / "seekbar-dark.png").read_bytes() == png_dark
        build.check_readmes_in_sync(root)

        assert "App commit: 111122223333444455556666777788889999aaaa" in summary.table
        assert "demo" in summary.table and "pngskin" in summary.table and "OK" in summary.table


def test_render_previews_parts() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        base = pathlib.Path(tmp)
        root = base / "repo"
        app_dir = base / "app"
        app_dir.mkdir(parents=True)
        _write_stub_readmes(root)
        _write_skin(root, "duo", *_two_part_skin())
        m, f = lyrics_skin("chat")
        m["id"] = "words"
        _write_skin(root, "words", m, {"preview/lyrics.webp": f["preview/lyrics.webp"]}, part="lyrics")
        lyrics_before = _snapshot_tree(root / "src" / "lyrics")

        def run(expected_ids: list[str]) -> None:
            def fake_render(_app, zips: list[pathlib.Path], out: pathlib.Path) -> None:
                assert [z.parent.name for z in zips] == expected_ids
                for z in zips:
                    d = out / z.parent.name
                    d.mkdir(parents=True, exist_ok=True)
                    for part in ("seekbar", "lyrics"):
                        for mode in ("light", "dark"):
                            (d / f"{part}-{mode}.png").write_bytes(
                                _make_tagged_png(800, 320, f"{part}-{mode};".encode())
                            )

            def fake_cwebp(src_png: pathlib.Path, dst: pathlib.Path, q: int) -> None:
                tag = src_png.name.encode()
                dst.write_bytes(_make_tagged_webp(800, 320, tag))

            render_previews.render_previews(
                app_dir, root=root, quiet=True, render_fn=fake_render,
                webp_converter=fake_cwebp, commit_fn=lambda _: "feedface",
            )

        duo = root / "src" / "seekbar" / "duo" / "preview"
        run(["duo"])
        assert b"seekbar-dark.png" in (duo / "seekbar-dark.webp").read_bytes()
        assert b"LYRICS_D" in (duo / "lyrics-dark.webp").read_bytes(), "lyrics picture was replaced"
        assert _snapshot_tree(root / "src" / "lyrics") == lyrics_before

        # Once the app draws lyrics, both parts and the lyrics-only skin are rendered.
        orig = render_previews.RENDERED_PARTS
        render_previews.RENDERED_PARTS = ("seekbar", "lyrics")
        try:
            run(["duo", "words"])
        finally:
            render_previews.RENDERED_PARTS = orig
        assert b"lyrics-light.png" in (duo / "lyrics-light.webp").read_bytes()
        assert b"seekbar-light.png" in (duo / "seekbar-light.webp").read_bytes()
        words = root / "src" / "lyrics" / "words" / "preview" / "lyrics.webp"
        assert b"lyrics-dark.png" in words.read_bytes()


def test_render_previews_single_path_uses_dark() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        base = pathlib.Path(tmp)
        root = base / "repo"
        app_dir = base / "app"
        app_dir.mkdir(parents=True)
        _write_stub_readmes(root)

        m, f = base_skin()
        m["id"] = "mono"
        m["version"] = 5
        m["preview"]["seekbar"] = "preview/seekbar.webp"
        files = {"preview/seekbar.webp": f["preview/seekbar-light.webp"]}
        _write_skin(root, "mono", m, files)
        orig_manifest = (root / "src" / "seekbar" / "mono" / "skin.json").read_bytes()

        def fake_render(_app: pathlib.Path, zips: list[pathlib.Path], out: pathlib.Path) -> None:
            assert [z.parent.name for z in zips] == ["mono"]
            d = out / "mono"
            d.mkdir(parents=True, exist_ok=True)
            (d / "seekbar-light.png").write_bytes(_make_tagged_png(800, 320, b"LIGHT_ONLY"))
            (d / "seekbar-dark.png").write_bytes(_make_tagged_png(800, 320, b"DARK_ONLY"))

        def fake_cwebp(src_png: pathlib.Path, dst_webp: pathlib.Path, q: int) -> None:
            raw = src_png.read_bytes()
            tag = b"DARK_ONLY" if b"DARK_ONLY" in raw else b"LIGHT_ONLY"
            dst_webp.write_bytes(_make_tagged_webp(800, 320, tag))

        summary = render_previews.render_previews(
            app_dir,
            ["mono"],
            root=root,
            quiet=True,
            render_fn=fake_render,
            webp_converter=fake_cwebp,
            commit_fn=lambda _: "abcdef0123456789",
        )

        pv_dir = root / "src" / "seekbar" / "mono" / "preview"
        assert sorted(p.name for p in pv_dir.iterdir()) == ["seekbar.webp"]
        data = (pv_dir / "seekbar.webp").read_bytes()
        assert b"DARK_ONLY" in data and b"LIGHT_ONLY" not in data
        assert (root / "src" / "seekbar" / "mono" / "skin.json").read_bytes() == orig_manifest
        assert len(summary.results) == 1
        build.check_readmes_in_sync(root)


def test_render_previews_render_failure_leaves_src_untouched() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        base = pathlib.Path(tmp)
        root = base / "repo"
        app_dir = base / "app"
        render_script = app_dir / "tool" / "skin_preview" / "render.sh"
        render_script.parent.mkdir(parents=True)
        render_script.write_text("#!/usr/bin/env bash\nexit 1\n", encoding="utf-8")
        _write_stub_readmes(root)

        for sid in ("alpha", "beta"):
            m, f = base_skin()
            m["id"] = sid
            _write_skin(root, sid, m, f)

        before_src = _snapshot_tree(root / "src")

        # Monkeypatch subprocess.run to verify command shape and partial-output failure handling.
        orig_subprocess_run = render_previews.subprocess.run
        recorded_cmd: list[str] = []
        recorded_cwd: pathlib.Path | None = None

        def fake_subprocess_run(cmd, cwd=None, capture_output=False, text=False, **kwargs):
            nonlocal recorded_cwd
            recorded_cmd[:] = list(cmd)
            recorded_cwd = cwd
            # Simulate render.sh writing alpha PNGs before failing on beta.
            out_idx = cmd.index("--out") + 1
            out_path = pathlib.Path(cmd[out_idx])
            (out_path / "alpha").mkdir(parents=True, exist_ok=True)
            (out_path / "alpha" / "seekbar-light.png").write_bytes(_make_tagged_png(800, 320, b"NEW"))
            (out_path / "alpha" / "seekbar-dark.png").write_bytes(_make_tagged_png(800, 320, b"NEW"))
            return subprocess.CompletedProcess(cmd, 1, stdout="", stderr="beta failed to decode")

        render_previews.subprocess.run = fake_subprocess_run
        try:
            try:
                render_previews.render_previews(
                    app_dir,
                    root=root,
                    quiet=True,
                    webp_converter=lambda src, dst, q: dst.write_bytes(make_webp_vp8l(800, 320)),
                )
            except render_previews.RenderError as e:
                assert "exit code 1" in str(e) and "beta failed to decode" in str(e)
            else:
                raise AssertionError("expected RenderError on non-zero render.sh exit")
        finally:
            render_previews.subprocess.run = orig_subprocess_run

        assert recorded_cwd == app_dir.resolve()
        assert recorded_cmd[:6] == ["nix", "develop", "-c", "nice", "-n", "19"]
        assert recorded_cmd[6] == "tool/skin_preview/render.sh"
        assert _snapshot_tree(root / "src") == before_src


def test_render_previews_oversized_quality_fallback_and_failure() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        base = pathlib.Path(tmp)
        root = base / "repo"
        app_dir = base / "app"
        app_dir.mkdir(parents=True)
        _write_stub_readmes(root)

        m, f = base_skin()
        m["id"] = "demo"
        m["version"] = 2
        _write_skin(root, "demo", m, f)

        def fake_render(_app: pathlib.Path, zips: list[pathlib.Path], out: pathlib.Path) -> None:
            for z in zips:
                d = out / z.parent.name
                d.mkdir(parents=True, exist_ok=True)
                (d / "seekbar-light.png").write_bytes(make_png(800, 320))
                (d / "seekbar-dark.png").write_bytes(make_png(800, 320))

        # 1) Oversized at q=90 and q=80, fits at q=70 -> succeeds with quality 70.
        tried_q70: list[int] = []

        def cwebp_fits_at_70(_src: pathlib.Path, dst: pathlib.Path, q: int) -> None:
            tried_q70.append(q)
            pad = check.MAX_PREVIEW_BYTES if q > 70 else 0
            dst.write_bytes(_make_tagged_webp(800, 320, f"q{q}".encode(), pad=pad))

        summary = render_previews.render_previews(
            app_dir,
            ["demo"],
            root=root,
            quiet=True,
            render_fn=fake_render,
            webp_converter=cwebp_fits_at_70,
            commit_fn=lambda _: "feedface",
        )
        assert tried_q70 == [90, 80, 70, 90, 80, 70]
        assert all(r.ok and r.quality == 70 for r in summary.results)
        assert b"q70" in (root / "src" / "seekbar" / "demo" / "preview" / "seekbar-light.webp").read_bytes()

        # 2) Fits at q=80 -> stops at 80 without trying 70.
        tried_q80: list[int] = []

        def cwebp_fits_at_80(_src: pathlib.Path, dst: pathlib.Path, q: int) -> None:
            tried_q80.append(q)
            pad = check.MAX_PREVIEW_BYTES if q > 80 else 0
            dst.write_bytes(_make_tagged_webp(800, 320, f"q{q}".encode(), pad=pad))

        summary80 = render_previews.render_previews(
            app_dir,
            ["demo"],
            root=root,
            quiet=True,
            render_fn=fake_render,
            webp_converter=cwebp_fits_at_80,
            commit_fn=lambda _: "feedface",
        )
        assert tried_q80 == [90, 80, 90, 80]
        assert all(r.ok and r.quality == 80 for r in summary80.results)

        # 3) Still > 100 KiB even at q=70 -> fails and leaves ALL skins in src/ untouched.
        m2, f2 = base_skin()
        m2["id"] = "huge"
        _write_skin(root, "huge", m2, f2)
        before_src = _snapshot_tree(root / "src")
        tried_fail: list[tuple[str, int]] = []

        def cwebp_huge_fails(src: pathlib.Path, dst: pathlib.Path, q: int) -> None:
            sid = src.parent.name
            tried_fail.append((sid, q))
            pad = check.MAX_PREVIEW_BYTES if sid == "huge" else 0
            dst.write_bytes(_make_tagged_webp(800, 320, b"OVER", pad=pad))

        try:
            render_previews.render_previews(
                app_dir,
                ["demo", "huge"],
                root=root,
                quiet=True,
                render_fn=fake_render,
                webp_converter=cwebp_huge_fails,
                commit_fn=lambda _: "feedface",
            )
        except render_previews.RenderError as e:
            assert "failed validation" in str(e)
        else:
            raise AssertionError("expected RenderError when WebP remains > 100 KiB at q=70")

        huge_qs = [q for sid, q in tried_fail if sid == "huge"]
        assert huge_qs == [90, 80, 70, 90, 80, 70]
        assert _snapshot_tree(root / "src") == before_src

        # 4) Oversized PNG (> 100 KiB) fails cleanly without touching src/.
        m3, _ = base_skin()
        m3["id"] = "bigpng"
        m3["preview"]["seekbar"] = "preview/seekbar.png"
        _write_skin(root, "bigpng", m3, {"preview/seekbar.png": make_png(800, 320)})
        before_png_src = _snapshot_tree(root / "src")

        def render_huge_png(_app: pathlib.Path, zips: list[pathlib.Path], out: pathlib.Path) -> None:
            d = out / "bigpng"
            d.mkdir(parents=True, exist_ok=True)
            big = _make_tagged_png(800, 320, b"BIG", pad=check.MAX_PREVIEW_BYTES)
            (d / "seekbar-light.png").write_bytes(big)
            (d / "seekbar-dark.png").write_bytes(big)

        try:
            render_previews.render_previews(
                app_dir,
                ["bigpng"],
                root=root,
                quiet=True,
                render_fn=render_huge_png,
                commit_fn=lambda _: "feedface",
            )
        except render_previews.RenderError as e:
            assert "failed validation" in str(e)
        else:
            raise AssertionError("expected RenderError for oversized PNG")
        assert _snapshot_tree(root / "src") == before_png_src


def test_render_previews_dry_run_and_missing_cwebp() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        base = pathlib.Path(tmp)
        root = base / "repo"
        app_dir = base / "app"
        app_dir.mkdir(parents=True)
        out_dir = base / "dry-out"
        _write_stub_readmes(root)

        m, f = base_skin()
        _write_skin(root, "demo", m, f)
        before_src = _snapshot_tree(root / "src")

        # 1) Missing cwebp fails early (before running render_fn) with nix shell hint.
        render_called = False

        def should_not_run(*_args) -> None:
            nonlocal render_called
            render_called = True

        try:
            render_previews.render_previews(
                app_dir,
                ["demo"],
                root=root,
                quiet=True,
                render_fn=should_not_run,
                find_cwebp=lambda: None,
            )
        except render_previews.RenderError as e:
            assert "nix shell 'nixpkgs#libwebp'" in str(e)
        else:
            raise AssertionError("expected RenderError when cwebp is missing")
        assert not render_called

        # 2) Dry run renders + converts + checks, keeps src/ untouched, skips second build.
        build_calls = 0
        orig_build_all = render_previews.build.build_all

        def counting_build_all(*args, **kwargs):
            nonlocal build_calls
            build_calls += 1
            return orig_build_all(*args, **kwargs)

        def fake_render(_app: pathlib.Path, zips: list[pathlib.Path], out: pathlib.Path) -> None:
            d = out / "demo"
            d.mkdir(parents=True, exist_ok=True)
            (d / "seekbar-light.png").write_bytes(_make_tagged_png(800, 320, b"DRY_L"))
            (d / "seekbar-dark.png").write_bytes(_make_tagged_png(800, 320, b"DRY_D"))

        def fake_cwebp(_src: pathlib.Path, dst: pathlib.Path, q: int) -> None:
            dst.write_bytes(_make_tagged_webp(800, 320, b"DRY_WEBP"))

        render_previews.build.build_all = counting_build_all
        try:
            summary = render_previews.render_previews(
                app_dir,
                ["demo"],
                root=root,
                out_dir=out_dir,
                dry_run=True,
                quiet=True,
                render_fn=fake_render,
                webp_converter=fake_cwebp,
                commit_fn=lambda _: "cafebabe",
            )
        finally:
            render_previews.build.build_all = orig_build_all

        assert build_calls == 1, f"expected 1 build_all call in --dry-run, got {build_calls}"
        assert _snapshot_tree(root / "src") == before_src
        assert summary.dry_run
        assert "Dry run" in summary.table
        assert "App commit: cafebabe" in summary.table
        assert (out_dir / "_staged" / "demo" / "preview" / "seekbar-light.webp").is_file()
        assert (out_dir / "_staged" / "demo" / "preview" / "seekbar-dark.webp").is_file()


def main() -> None:
    test_checks()
    test_scene_checks()
    test_motion_checks()
    test_lyrics_checks()
    test_code_checks()
    test_list_checks()
    test_dialog_checks()
    test_dialog_scene_seams()
    test_deterministic_build()
    test_single_preview_build()
    test_cli_wrong_type_no_traceback()
    test_repo_readmes_in_sync()
    test_readme_gallery_sync_and_drift()
    test_readme_gallery_single_preview_and_escaping()
    test_two_part_build()
    test_published_seekbar_skins_unchanged()
    test_render_previews_light_dark_and_version_preserved()
    test_render_previews_single_path_uses_dark()
    test_render_previews_parts()
    test_render_previews_render_failure_leaves_src_untouched()
    test_render_previews_oversized_quality_fallback_and_failure()
    test_render_previews_dry_run_and_missing_cwebp()
    test_render_previews_refuses_out_dir_inside_repo()
    print(
        "test_tools ok: all check, deterministic build, README gallery sync, "
        "and render_previews tests passed"
    )


def test_render_previews_refuses_out_dir_inside_repo() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        base = pathlib.Path(tmp)
        root = base / "repo"
        app_dir = base / "app"
        app_dir.mkdir(parents=True)
        _write_stub_readmes(root)
        m, f = base_skin()
        _write_skin(root, "demo", m, f)
        before_src = _snapshot_tree(root / "src")
        try:
            render_previews.render_previews(
                app_dir, ["demo"], root=root, out_dir=root / "src" / "seekbar",
                quiet=True, render_fn=lambda *_a: None,
            )
        except render_previews.RenderError as e:
            assert "outside the repository" in str(e)
        else:
            raise AssertionError("out_dir inside the repo must be refused")
        assert _snapshot_tree(root / "src") == before_src


if __name__ == "__main__":
    main()
