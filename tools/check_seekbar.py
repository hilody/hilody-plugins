#!/usr/bin/env python3
"""Check that every seekbar plugin in src/seekbar/<slug>/ follows the seekbar format v1 rules.

The rules mirror what the Hilody app enforces at install time (strict, first problem wins,
the message names the key path). Lottie rules: tools/lottie_rules.py (port of the app's lottie_rules.dart).

  python3 -I tools/check_seekbar.py             check every sample
  python3 -I tools/check_seekbar.py --selftest  build hostile manifests in memory, each must be refused
"""
import io
import json
import pathlib
import re
import struct
import sys
import zipfile
import importlib.util

ROOT = pathlib.Path(__file__).resolve().parent.parent
SEEKBAR_DIR = ROOT / "src" / "seekbar"
LOTTIE_FIXTURES = ROOT / "tools" / "fixtures" / "seekbar" / "lottie"

# python3 -I leaves the script folder off sys.path, so load the sibling module by path
_spec = importlib.util.spec_from_file_location("lottie_rules", pathlib.Path(__file__).resolve().parent / "seekbar" / "lottie_rules.py")
lottie_rules = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(lottie_rules)

MIB = 1024 * 1024
ROLES = {"primary", "secondary", "tertiary", "onSurface", "onSurfaceVariant"}
HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")
ASSET = re.compile(r"^assets/[A-Za-z0-9_.-]{1,64}\.(png|webp)$")
LOTTIE_ASSET = re.compile(r"^assets/[A-Za-z0-9_.-]{1,64}\.json$")

WAVE = {"density": {"loose", "mid", "dense"}, "color": {"solid", "grad", "height"}, "rest": {"dim", "outline", "hide"}}
KIND_KEYS = {
    **{k: WAVE for k in ("bars", "dots", "line", "mirror")},
    "squig": {"amplitude": {"low", "mid", "high"}, "wavelength": {"short", "mid", "long"},
              "motion": {"drift", "music", "still"}, "thumb": {"bar", "dot", "none"}},
    "flat": {"thickness": {"thin", "mid", "thick"}, "stroke": {"solid", "dots", "dashes"}, "thumb": {"bar", "dot", "none"}, "color": {"solid", "grad"}},
    "strands": {
        "count": "int:2..4",
        "amplitude": {"low", "mid", "high"},
        "motion": {"drift", "music", "still"},
        "thumb": {"bar", "dot", "none"},
        "color": {"solid", "grad", "perStrand"},
        "pinch": "bool",
    },
}
TOP_KEYS = {"track", "colors", "baseline", "glow", "thumb", "emitter"}
SPRITE_KEYS = {"image", "frames", "fps", "size", "anchor", "tint", "paused"}
LOTTIE_KEYS = {"lottie", "size", "anchor", "recolor", "paused"}
EMITTER_KEYS = {"image", "tint", "size", "rate", "life", "velocity", "spin", "fade"}


class Problem(Exception):
    pass


def bad(path: str, why: str):
    raise Problem(f"{path}: {why}")


def is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def colour(path: str, v) -> None:
    if isinstance(v, str) and (v in ROLES or HEX.match(v)):
        return
    bad(path, f"{v!r}: a theme role ({', '.join(sorted(ROLES))}) or # plus 6 hex digits")


def pair(path: str, v, lo: float, hi: float, ints: bool = False):
    if not isinstance(v, list) or len(v) != 2 or not all(is_num(x) for x in v):
        bad(path, "must be [a, b] numbers")
    if not all(lo <= x <= hi for x in v):
        bad(path, f"values must be {lo}..{hi}")
    return v


def range_pair(path: str, v, lo: float, hi: float):
    pair(path, v, lo, hi)
    if v[0] > v[1]:
        bad(path, "min must be <= max")


# ---- images: header only, like the app --------------------------------------------------------

def image_info(path: str, data: bytes) -> tuple[int, int]:
    """Returns (width, height); refuses anything that is not a plain PNG / WebP.

    A truncated header is a refusal, never a Python exception."""
    try:
        return _image_info(path, data)
    except (struct.error, IndexError):
        bad(path, "image header is truncated")


def _image_info(path: str, data: bytes) -> tuple[int, int]:
    ext = path.rsplit(".", 1)[-1]
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        kind = "png"
        if data[12:16] != b"IHDR" or len(data) < 24:
            bad(path, "PNG: IHDR missing")
        w, h = struct.unpack(">II", data[16:24])
        pos = 8
        while pos + 8 <= len(data):
            ln, typ = struct.unpack(">I4s", data[pos:pos + 8])
            if typ == b"acTL":
                bad(path, "animated PNG is not allowed")
            if typ == b"IDAT":
                break
            pos += 12 + ln
    elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        kind = "webp"
        fourcc = data[12:16]
        if len(data) < 30:
            bad(path, "WebP: header is truncated")
        if fourcc == b"VP8 ":
            if data[23:26] != b"\x9d\x01\x2a":
                bad(path, "WebP: bad VP8 frame header")
            w, h = struct.unpack("<HH", data[26:30])
            w, h = w & 0x3FFF, h & 0x3FFF
        elif fourcc == b"VP8L":
            if data[20] != 0x2F:
                bad(path, "WebP: bad VP8L signature")
            bits = struct.unpack("<I", data[21:25])[0]
            w, h = (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
        elif fourcc == b"VP8X":
            if data[20] & 0x02:
                bad(path, "animated WebP is not allowed")
            w = int.from_bytes(data[24:27], "little") + 1
            h = int.from_bytes(data[27:30], "little") + 1
        else:
            bad(path, "WebP: unknown chunk")
    else:
        bad(path, "not a PNG or WebP image")
    if kind != ext:
        bad(path, f"extension .{ext} does not match the {kind.upper()} data")
    if not (1 <= w <= 2048 and 1 <= h <= 2048):
        bad(path, f"{w}x{h}: each side must be 1..2048 px")
    return w, h


# ---- manifest ---------------------------------------------------------------------------------

def check_track(t) -> None:
    if not isinstance(t, dict):
        bad("seekbar.track", "must be an object")
    kind = t.get("kind")
    if kind not in KIND_KEYS:
        bad("seekbar.track.kind", f"must be one of {sorted(KIND_KEYS)}")
    allowed = KIND_KEYS[kind]
    for k, v in t.items():
        if k == "kind":
            continue
        if k not in allowed:
            bad(f"seekbar.track.{k}", f"not a key of kind {kind}")
        rule = allowed[k]
        if rule == "bool":
            if not isinstance(v, bool):
                bad(f"seekbar.track.{k}", "must be a boolean")
        elif isinstance(rule, str) and rule.startswith("int:"):
            lo, hi = (int(x) for x in rule[4:].split(".."))
            if not is_int(v) or not (lo <= v <= hi):
                bad(f"seekbar.track.{k}", f"must be an integer {lo}..{hi}")
        elif v not in rule:
            bad(f"seekbar.track.{k}", f"must be one of {sorted(rule)}")


def check_image_part(part: str, a: dict, files: dict, used: set, frames_ok: bool):
    """Checks `image` + `size` (+ `tint`); returns (width, height) of the image."""
    img = a.get("image")
    if not isinstance(img, str) or not ASSET.match(img):
        bad(f"seekbar.{part}.image", "assets/<A-Za-z0-9_.->.png or .webp (name 1-64 chars)")
    if img not in files:
        bad(f"seekbar.{part}.image", f"{img} is not in the package")
    used.add(img)
    data = files[img]
    if len(data) > 512 * 1024:
        bad(f"seekbar.{part}.image", "image file is larger than 512 KiB")
    return image_info(img, data)


def check_size_anchor(part: str, a: dict) -> None:
    if "size" not in a:
        bad(f"seekbar.{part}.size", "required")
    s = a["size"]
    if not isinstance(s, list) or len(s) != 2 or not all(is_num(x) for x in s):
        bad(f"seekbar.{part}.size", "must be [w, h] numbers")
    if not (4 <= s[0] <= 64 and 4 <= s[1] <= 72):
        bad(f"seekbar.{part}.size", "width 4-64, height 4-72 (the seek bar band is 72 high)")
    if "anchor" in a:
        pair(f"seekbar.{part}.anchor", a["anchor"], 0, 1)
    if "tint" in a:
        colour(f"seekbar.{part}.tint", a["tint"])


def check_thumb(th, files: dict, used: set) -> None:
    if not isinstance(th, dict):
        bad("seekbar.thumb", "must be an object")
    lottie = "lottie" in th
    if lottie == ("image" in th):
        bad("seekbar.thumb", "exactly one of image / lottie")
    for k in th:
        if k not in (LOTTIE_KEYS if lottie else SPRITE_KEYS):
            bad(f"seekbar.thumb.{k}", "unknown key")
    check_size_anchor("thumb", th)
    # The app lets the skin layer bleed 24 past the band; a thumb up to 32 wide always fits (Hilody 18/12).
    if not (th["size"][0] <= 32 and th["size"][1] <= 32):
        bad("seekbar.thumb.size", "thumb at most 32 x 32 (particles may be up to 64)")
    if lottie:
        src = th["lottie"]
        if not isinstance(src, str) or not LOTTIE_ASSET.match(src):
            bad("seekbar.thumb.lottie", "assets/<name>.json")
        if src not in files:
            bad("seekbar.thumb.lottie", f"{src} is not in the package")
        used.add(src)
        recolor = th.get("recolor", {})
        if not isinstance(recolor, dict):
            bad("seekbar.thumb.recolor", "must be an object")
        for k, v in recolor.items():
            colour(f"seekbar.thumb.recolor.{k}", v)
        p = th.get("paused", 0)
        if p != "freeze" and not is_int(p):
            bad("seekbar.thumb.paused", 'a frame index or "freeze"')
        token = lottie_rules.check_lottie(files[src], list(recolor), None if p == "freeze" else p)
        if token:
            where = {"recolor": "seekbar.thumb.recolor", "paused": "seekbar.thumb.paused"}.get(token, "seekbar.thumb.lottie")
            bad(where, f"Lottie rule {token}: {lottie_rules.REASONS[token]}")
        return
    w, _ = check_image_part("thumb", th, files, used, True)
    frames, fps = th.get("frames", 1), th.get("fps", 12)
    if not is_int(frames) or not 1 <= frames <= 64:
        bad("seekbar.thumb.frames", "integer 1..64")
    if not is_int(fps) or not 1 <= fps <= 30:
        bad("seekbar.thumb.fps", "integer 1..30")
    if w % frames:
        bad("seekbar.thumb.frames", f"image width {w} is not divisible by {frames}")
    p = th.get("paused", 0)
    if not is_int(p) or not 0 <= p <= frames - 1:
        bad("seekbar.thumb.paused", f"integer 0..{frames - 1}")


def check_emitter(em, files: dict, used: set) -> None:
    if not isinstance(em, dict):
        bad("seekbar.emitter", "must be an object")
    for k in em:
        if k not in EMITTER_KEYS:
            bad(f"seekbar.emitter.{k}", "unknown key")
    check_image_part("emitter", em, files, used, False)
    check_size_anchor("emitter", em)
    for k in ("rate", "life", "velocity"):
        if k not in em:
            bad(f"seekbar.emitter.{k}", "required")
    if not is_num(em["rate"]) or not 0 < em["rate"] <= 20:
        bad("seekbar.emitter.rate", "0 < rate <= 20 per second")
    range_pair("seekbar.emitter.life", em["life"], 0, 3)
    if em["life"][0] <= 0:
        bad("seekbar.emitter.life", "min must be > 0")
    v = em["velocity"]
    if not isinstance(v, dict) or set(v) != {"x", "y"}:
        bad("seekbar.emitter.velocity", "must be {x: [min, max], y: [min, max]}")
    for ax in ("x", "y"):
        range_pair(f"seekbar.emitter.velocity.{ax}", v[ax], -200, 200)
    if "spin" in em:
        range_pair("seekbar.emitter.spin", em["spin"], -720, 720)
    if "fade" in em and not isinstance(em["fade"], bool):
        bad("seekbar.emitter.fade", "must be true or false")


def validate(slug: str, p: dict, files: dict) -> None:
    """files: package path -> bytes, plugin.json included. Raises Problem."""
    m, s = p.get("metadata"), p.get("seekbar")
    if not isinstance(m, dict):
        bad("metadata", "missing")
    if m.get("apiVersion") != 1 or isinstance(m.get("apiVersion"), bool):
        bad("metadata.apiVersion", "must be 1")
    if m.get("type") != "seekbar":
        bad("metadata.type", "must be seekbar")
    if m.get("slug") and m["slug"] != slug:
        bad("metadata.slug", "must match the folder name")
    for k, lim in (("name", 80), ("author", 80)):
        if not isinstance(m.get(k), str) or not 1 <= len(m[k]) <= lim:
            bad(f"metadata.{k}", f"text 1..{lim} (author is required by this repo)")
    v = m.get("version")  # the app: an integer 1..2147483647 (a string is refused)
    if not is_int(v) or not 1 <= v <= 2147483647:
        bad("metadata.version", "integer 1..2147483647")
    if "description" in m and (not isinstance(m["description"], str) or len(m["description"]) > 500):
        bad("metadata.description", "text up to 500")
    # the app trims the text before counting, so whitespace only is empty
    if not isinstance(m.get("license"), str) or not 1 <= len(m["license"].strip()) <= 64:
        bad("metadata.license", "required text 1..64")
    if m.get("hosts", []) != []:
        bad("metadata.hosts", "must be absent or []")
    if "script" in p:
        bad("script", "seekbar plugins carry no code")
    # the app: config absent, null, {} or [] is fine; anything else is refused
    if p.get("config") not in (None, {}, []):
        bad("config", "seekbar plugins have no options")
    # Intentionally stricter than the app (it only counts src/*.js): no .js anywhere, for author hygiene.
    if any(n.endswith(".js") for n in files):
        bad("src", "seekbar plugins carry no code (src/*.js)")
    if not isinstance(s, dict):
        bad("seekbar", "missing")
    for k in s:
        if k not in TOP_KEYS:
            bad(f"seekbar.{k}", "unknown key")
    if "track" not in s:
        bad("seekbar.track", "required")
    check_track(s["track"])
    if "colors" in s:
        c = s["colors"]
        if not isinstance(c, dict):
            bad("seekbar.colors", "must be an object")
        for k, v in c.items():
            if k not in ("primary", "secondary"):
                bad(f"seekbar.colors.{k}", "unknown key")
            colour(f"seekbar.colors.{k}", v)
    if "baseline" in s and not (is_num(s["baseline"]) and 0.2 <= s["baseline"] <= 0.9):
        bad("seekbar.baseline", "number 0.2..0.9")
    if "glow" in s and not (is_num(s["glow"]) and 0 <= s["glow"] <= 16):
        bad("seekbar.glow", "number 0..16")
    used: set = set()
    if "thumb" in s:
        check_thumb(s["thumb"], files, used)
    if "emitter" in s:
        check_emitter(s["emitter"], files, used)
    # Intentionally stricter than the app, which silently drops unreferenced assets.
    for n in files:
        if n.startswith("assets/") and n not in used:
            bad(n, "not referenced by plugin.json (only referenced assets are stored)")
    unpacked = sum(len(b) for b in files.values())
    if unpacked > MIB:
        bad("package", "unpacked size is larger than 1 MiB")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for n, b in files.items():
            z.writestr(n, b)
    if buf.tell() > MIB:
        bad("package", "zip is larger than 1 MiB")


def check_plugin(plugin_dir: pathlib.Path) -> None:
    slug = plugin_dir.name
    pj = plugin_dir / "plugin.json"
    if not pj.is_file():
        raise SystemExit(f"{slug}: plugin.json not found")
    files = {f.relative_to(plugin_dir).as_posix(): f.read_bytes() for f in sorted(plugin_dir.rglob("*")) if f.is_file()}
    try:
        validate(slug, json.loads(pj.read_text(encoding="utf-8")), files)
    except Problem as e:
        raise SystemExit(f"{slug}: {e}")
    print(f"ok {slug}")


# ---- self-test --------------------------------------------------------------------------------

def _png(w=8, h=8, extra=b"") -> bytes:
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + b"\0\0\0\0"
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + extra + chunk(b"IDAT", b"")


# fixture -> reason token; same as the app's test/plugins/domain/lottie_rules_test.dart, except the two
# files with a repeated key, which this checker refuses as duplicate-key (the app re-encodes them).
LOTTIE_FIXTURE_REASONS = {
    "matte": "matte", "expression": "expression", "image_layer": "layer-type", "precomp": "assets",
    "deep_nesting": "depth", "nodes_20001": "nodes", "frames_301": "duration", "repeater_1e6": "number",
    "repeater_1e5": "shape", "star_pt_1e6": "number", "star_pt_1e5": "star-points", "star_pt_e": "star-points",
    "slots": "slots", "slot_sid_only": "slots", "dash_huge": "dash", "gradient_p_17": "gradient",
    "gradient_p_1e9": "number", "number_huge": "number", "unknown_shape_key": "key", "easing_y_100": "easing",
    "easing_no_t": "easing", "easing_with_ty": "easing", "easing_65_unique": "easing",
    "dup_ty_rp": "duplicate-key", "dup_layers": "duplicate-key", "parent_cycle": "parent-cycle",
    "duplicate_ind": "layer-index", "parent_missing": "parent", "merge_mm": "shape",
}


def lottie_fixtures(failed: list) -> int:
    """Runs every fixture file; appends mismatches to `failed`; returns the count."""
    files = {f.stem: f for f in sorted(LOTTIE_FIXTURES.glob("*.json"))}
    for name in files.keys() ^ (LOTTIE_FIXTURE_REASONS.keys() | {"valid_vinyl"}):
        failed.append(f"lottie fixture {name}: missing file or missing expectation")
    for name, f in files.items():
        if name == "valid_vinyl":
            got, want = lottie_rules.check_lottie(f.read_bytes(), ["label"]), None
        else:
            got, want = lottie_rules.check_lottie(f.read_bytes()), LOTTIE_FIXTURE_REASONS.get(name)
        if got != want:
            failed.append(f"lottie fixture {name}: got {got}, wanted {want}")
    return len(files)


def lottie_limits(failed: list) -> None:
    """Boundary cases the app tests inline: the limit itself passes, one past it is refused."""
    import copy
    vinyl = json.loads((LOTTIE_FIXTURES / "valid_vinyl.json").read_text("utf-8"))

    def run(edit, recolor=(), paused=None):
        r = copy.deepcopy(vinyl)
        edit(r)
        return lottie_rules.check_lottie(json.dumps(r).encode(), recolor, paused)

    def shapes(r, items):
        r["layers"][0]["shapes"] = items

    def chain(n):
        def f(r):
            layer = r["layers"][0]
            r["layers"] = [{**layer, "ind": i, **({"parent": i - 1} if i > 1 else {})} for i in range(1, n + 1)]
        return f

    def eas(n, uniq=True):
        def f(r):
            def h(y):
                return {"i": {"x": [0.5], "y": [y]}, "o": {"x": [0.1], "y": [0]}}
            ks = [{"t": i, "s": [0], **h(i / 64 if uniq else 0.25)} for i in range(n)] + [{"t": n, "s": [360]}]
            r["layers"][0]["ks"]["r"] = {"a": 1, "k": ks}
        return f

    def groups(n, nm=None):
        return lambda r: shapes(r, [{"ty": "gr", "nm": nm or f"g{i}", "it": []} for i in range(n)])

    def nest(n):  # root is depth 1, so meta holding n nested maps reaches depth n + 1
        def f(r):
            d = {}
            for _ in range(n - 1):
                d = {"a": d}
            r["meta"] = d
        return f

    def star(k):
        return lambda r: shapes(r, [{"ty": "sr", "pt": {"a": 0, "k": k}}])

    def grad(p):
        return lambda r: shapes(r, [{"ty": "gr", "nm": "g", "it": [{"ty": "gf", "t": 1, "g": {"p": p, "k": {"a": 0, "k": [0, 1, 1, 1]}}}]}])

    def set_st(v):
        return lambda r: r["layers"][0].update(st=v)

    names8 = [f"g{i}" for i in range(8)]
    long64, long65 = "n" * 64, "n" * 65
    emoji40 = "\U0001F600" * 40  # 40 characters, 80 UTF-16 units
    cases = [
        ("20 layers", chain(20), (), None, None), ("21 layers", chain(21), (), None, "layers"),
        ("8 recolor names", groups(8), names8, None, None),
        ("9 recolor names", groups(9), [f"g{i}" for i in range(9)], None, "recolor"),
        ("name of 64", groups(1, long64), [long64], None, None),
        ("name of 65", groups(1, long65), [long65], None, "recolor"),
        ("40 emoji name (80 UTF-16 units)", groups(1, emoji40), [emoji40], None, "recolor"),
        ("paused 59", lambda r: None, (), 59, None), ("paused 60", lambda r: None, (), 60, "paused"),
        ("64 different easings", eas(64), (), None, None), ("65 different easings", eas(65), (), None, "easing"),
        ("100 repeated easings", eas(100, False), (), None, None),
        ("star pt 64", star(64), (), None, None), ("star pt 65", star(65), (), None, "star-points"),
        ("star keyframes s/e 64", star([{"t": 0, "s": [5], "e": [64]}]), (), None, None),
        ("g.p 16", grad(16), (), None, None), ("g.p 17", grad(17), (), None, "gradient"),
        ("number 1e5", set_st(100000), (), None, None), ("number 100001", set_st(100001), (), None, "number"),
        ("depth 32", nest(31), (), None, None), ("depth 33", nest(32), (), None, "depth"),
        ("fr 60 / 1", lambda r: r.update(fr=60), (), None, None),
        ("300 frames", lambda r: r.update(op=300), (), None, None), ("301 frames", lambda r: r.update(op=301), (), None, "duration"),
        ("canvas 1024", lambda r: r.update(w=1024, h=1024), (), None, None), ("canvas 1025", lambda r: r.update(w=1025), (), None, "canvas"),
    ]
    for name, edit, recolor, paused, want in cases:
        got = run(edit, list(recolor), paused)
        if got != want:
            failed.append(f"lottie limit {name}: got {got}, wanted {want}")


def selftest() -> None:
    def base():
        return {
            "metadata": {"apiVersion": 1, "type": "seekbar", "name": "T", "version": 1, "author": "a", "license": "CC0-1.0"},
            "seekbar": {"track": {"kind": "flat"}},
        }

    def with_thumb(**kw):
        p = base()
        p["seekbar"]["thumb"] = {"image": "assets/t.png", "size": [16, 16], **kw}
        return p

    def emitter(**kw):
        p = base()
        e = {"image": "assets/t.png", "size": [8, 8], "rate": 2, "life": [1, 2], "velocity": {"x": [0, 1], "y": [-5, 0]}}
        e.update(kw)
        p["seekbar"]["emitter"] = e
        return p

    def edit(fn):
        p = base()
        fn(p)
        return p

    img = {"assets/t.png": _png()}
    cases = [  # (name, manifest, files, expected key path in the message)
        ("apiVersion", edit(lambda p: p["metadata"].update(apiVersion=2)), {}, "metadata.apiVersion"),
        ("type", edit(lambda p: p["metadata"].update(type="lyrics")), {}, "metadata.type"),
        ("no license", edit(lambda p: p["metadata"].pop("license")), {}, "metadata.license"),
        ("long license", edit(lambda p: p["metadata"].update(license="x" * 65)), {}, "metadata.license"),
        ("hosts", edit(lambda p: p["metadata"].update(hosts=["a.com"])), {}, "metadata.hosts"),
        ("script", edit(lambda p: p.update(script={"x": "y"})), {}, "script"),
        ("config", edit(lambda p: p.update(config=[{"key": "k"}])), {}, "config"),
        ("src js", base(), {"src/a.js": b"1"}, "src"),
        ("nested js", base(), {"src/a/b.js": b"1"}, "src"),
        ("config empty string", edit(lambda p: p.update(config="")), {}, "config"),
        ("config zero", edit(lambda p: p.update(config=0)), {}, "config"),
        ("blank license", edit(lambda p: p["metadata"].update(license="   ")), {}, "metadata.license"),
        ("string version", edit(lambda p: p["metadata"].update(version="1")), {}, "metadata.version"),
        ("version 0", edit(lambda p: p["metadata"].update(version=0)), {}, "metadata.version"),
        ("anchor null", with_thumb(anchor=None), img, "seekbar.thumb.anchor"),
        ("truncated png", with_thumb(), {"assets/t.png": _png()[:20]}, "IHDR"),
        ("truncated webp vp8", with_thumb(image="assets/t.webp"), {"assets/t.webp": b"RIFF\0\0\0\0WEBPVP8 \0\0\0\0\0\0\0"}, "truncated"),
        ("truncated webp vp8l", with_thumb(image="assets/t.webp"), {"assets/t.webp": b"RIFF\0\0\0\0WEBPVP8L\0\0\0\0"}, "truncated"),
        ("truncated webp vp8x", with_thumb(image="assets/t.webp"), {"assets/t.webp": b"RIFF\0\0\0\0WEBPVP8X\0\0\0\0\0"}, "truncated"),
        ("unknown top key", edit(lambda p: p["seekbar"].update(feedback=1)), {}, "seekbar.feedback"),
        ("no track", edit(lambda p: p["seekbar"].pop("track")), {}, "seekbar.track"),
        ("bad kind", edit(lambda p: p["seekbar"].update(track={"kind": "x"})), {}, "seekbar.track.kind"),
        ("amplitude on bars", edit(lambda p: p["seekbar"].update(track={"kind": "bars", "amplitude": "low"})), {}, "seekbar.track.amplitude"),
        ("bad density", edit(lambda p: p["seekbar"].update(track={"kind": "bars", "density": "x"})), {}, "seekbar.track.density"),
        ("height on flat", edit(lambda p: p["seekbar"].update(track={"kind": "flat", "color": "height"})), {}, "seekbar.track.color"),
        ("bad stroke", edit(lambda p: p["seekbar"].update(track={"kind": "flat", "stroke": "wavy"})), {}, "seekbar.track.stroke"),
        ("stroke on bars", edit(lambda p: p["seekbar"].update(track={"kind": "bars", "stroke": "dots"})), {}, "seekbar.track.stroke"),
        ("rest on squig", edit(lambda p: p["seekbar"].update(track={"kind": "squig", "rest": "dim"})), {}, "seekbar.track.rest"),
        ("strands count 1", edit(lambda p: p["seekbar"].update(track={"kind": "strands", "count": 1})), {}, "seekbar.track.count"),
        ("strands count 5", edit(lambda p: p["seekbar"].update(track={"kind": "strands", "count": 5})), {}, "seekbar.track.count"),
        ("strands count bool", edit(lambda p: p["seekbar"].update(track={"kind": "strands", "count": True})), {}, "seekbar.track.count"),
        ("strands pinch string", edit(lambda p: p["seekbar"].update(track={"kind": "strands", "pinch": "yes"})), {}, "seekbar.track.pinch"),
        ("strands bad color", edit(lambda p: p["seekbar"].update(track={"kind": "strands", "color": "height"})), {}, "seekbar.track.color"),
        ("pinch on squig", edit(lambda p: p["seekbar"].update(track={"kind": "squig", "pinch": True})), {}, "seekbar.track.pinch"),
        ("short hex", edit(lambda p: p["seekbar"].update(colors={"primary": "#fff"})), {}, "seekbar.colors.primary"),
        ("bad role", edit(lambda p: p["seekbar"].update(colors={"secondary": "red"})), {}, "seekbar.colors.secondary"),
        ("baseline", edit(lambda p: p["seekbar"].update(baseline=0.95)), {}, "seekbar.baseline"),
        ("glow", edit(lambda p: p["seekbar"].update(glow=17)), {}, "seekbar.glow"),
        ("thumb missing file", with_thumb(), {}, "seekbar.thumb.image"),
        ("thumb bad name", with_thumb(image="assets/../x.png"), img, "seekbar.thumb.image"),
        ("thumb gif ext", with_thumb(image="assets/t.gif"), img, "seekbar.thumb.image"),
        ("frames 0", with_thumb(frames=0), img, "seekbar.thumb.frames"),
        ("frames 65", with_thumb(frames=65), {"assets/t.png": _png(65, 8)}, "seekbar.thumb.frames"),
        ("width % frames", with_thumb(frames=3), img, "seekbar.thumb.frames"),
        ("fps 31", with_thumb(fps=31), img, "seekbar.thumb.fps"),
        ("size small", with_thumb(size=[3, 16]), img, "seekbar.thumb.size"),
        ("size tall", with_thumb(size=[16, 73]), img, "seekbar.thumb.size"),
        ("anchor", with_thumb(anchor=[1.5, 0]), img, "seekbar.thumb.anchor"),
        ("paused", with_thumb(frames=2, paused=2), {"assets/t.png": _png(8, 8)}, "seekbar.thumb.paused"),
        ("thumb unknown key", with_thumb(rate=1), img, "seekbar.thumb.rate"),
        ("thumb tint", with_thumb(tint="#12345"), img, "seekbar.thumb.tint"),
        ("emitter rate 0", emitter(rate=0), img, "seekbar.emitter.rate"),
        ("emitter rate 21", emitter(rate=21), img, "seekbar.emitter.rate"),
        ("emitter life 0", emitter(life=[0, 1]), img, "seekbar.emitter.life"),
        ("emitter life 4", emitter(life=[1, 4]), img, "seekbar.emitter.life"),
        ("emitter life order", emitter(life=[2, 1]), img, "seekbar.emitter.life"),
        ("velocity cap", emitter(velocity={"x": [0, 201], "y": [0, 1]}), img, "seekbar.emitter.velocity.x"),
        ("velocity order", emitter(velocity={"x": [0, 1], "y": [5, 1]}), img, "seekbar.emitter.velocity.y"),
        ("spin cap", emitter(spin=[0, 721]), img, "seekbar.emitter.spin"),
        ("fade", emitter(fade=1), img, "seekbar.emitter.fade"),
        ("apng", with_thumb(), {"assets/t.png": _png(extra=struct.pack(">I", 8) + b"acTL" + b"\0" * 12)}, "animated PNG"),
        ("not an image", with_thumb(), {"assets/t.png": b"hello"}, "not a PNG or WebP"),
        ("png as webp", with_thumb(image="assets/t.webp"), {"assets/t.webp": _png()}, "does not match"),
        ("webp as png", with_thumb(), {"assets/t.png": b"RIFF\0\0\0\0WEBPVP8L\0\0\0\0\x2f\x07\xc0\x01\0" + b"\0" * 8}, "does not match"),
        ("animated webp", with_thumb(image="assets/t.webp"),
         {"assets/t.webp": b"RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0\x02" + b"\0" * 20}, "animated WebP"),
        ("2049 px", with_thumb(), {"assets/t.png": _png(2049, 8)}, "1..2048"),
        ("image 512 KiB", with_thumb(), {"assets/t.png": _png() + b"\0" * (512 * 1024)}, "512 KiB"),
        ("unreferenced asset", base(), {"assets/x.png": _png()}, "not referenced"),
        ("unpacked 1 MiB", with_thumb(), {"assets/t.png": _png(), "plugin.json": b"\0" * (MIB + 1)}, "1 MiB"),
    ]
    failed = []
    for name, manifest, files, want in cases:
        try:
            validate("t", manifest, dict(files))
            failed.append(f"{name}: accepted")
        except Problem as e:
            if want not in str(e):
                failed.append(f"{name}: refused with {e}, wanted {want!r}")
    try:  # a valid thumb must pass, so the cases above fail for their own reason only
        validate("t", with_thumb(frames=2), {"assets/t.png": _png(8, 8)})
        validate("t", emitter(), dict(img))
        validate("t", edit(lambda p: p["seekbar"].update(track={
            "kind": "strands", "count": 3, "amplitude": "high",
            "motion": "music", "thumb": "dot", "color": "perStrand", "pinch": True,
        })), {})
    except Problem as e:
        failed.append(f"valid manifest refused: {e}")
    fixtures = lottie_fixtures(failed)
    lottie_limits(failed)
    if failed:
        raise SystemExit("selftest failed:\n  " + "\n  ".join(failed))
    print(f"selftest ok: {len(cases)} hostile cases and {fixtures} Lottie fixtures")


def main() -> None:
    if "--selftest" in sys.argv:
        selftest()
        return
    if not SEEKBAR_DIR.exists():
        raise SystemExit("No src/seekbar directory found")
    dirs = [d for d in sorted(SEEKBAR_DIR.iterdir()) if d.is_dir() and (d / "plugin.json").exists()]
    if not dirs:
        raise SystemExit("No seekbar plugins found in src/seekbar")
    for d in dirs:
        check_plugin(d)
    print(f"\nAll {len(dirs)} seekbar plugin(s) passed validation.")


if __name__ == "__main__":
    main()
