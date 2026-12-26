#!/usr/bin/env python3
"""Validate every skin in src/*/<id>/skin.json against the Hilody skin v1 rules.

Unlike the app (which ignores unknown keys so newer skins still open on older
builds), this tool treats unknown keys as errors so authors catch typos early.

Usage:
  python3 tools/check.py
"""
import importlib.util
import io
import json
import math
import pathlib
import re
import struct
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / "src"

# Load sibling lottie_rules.py by path so python3 -I works too.
_spec = importlib.util.spec_from_file_location(
    "lottie_rules",
    pathlib.Path(__file__).resolve().parent / "lottie_rules.py",
)
lottie_rules = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(lottie_rules)

KIB = 1024
MIB = 1024 * 1024
MAX_MANIFEST_BYTES = 256 * KIB
MAX_PREVIEW_BYTES = 100 * KIB
MAX_ASSET_IMAGE_BYTES = 512 * KIB
MAX_IMAGE_SIDE = 2048
MAX_VERSION = 1_000_000
BAND_HEIGHT = 72
SCENE_TILE_WIDTH = (24, 144)
# Seek bar widths of common phones; a tile stretched more than this looks wrong there.
PHONE_BAND_WIDTHS = (340, 352)
MAX_TILE_STRETCH = 0.12
# [amplitude, seconds] ranges of the thumb's motion keys, as in the app's seekbar_limits.dart.
THUMB_MOTION = {
    "bob": ((0, 6), (1, 8)),
    "sway": ((0, 15), (1, 8)),
    "bounce": ((0, 6), (0.3, 1)),
}
THUMB_PULSE = (0, 0.4)
# Thumb scale at the start and at the end of the song; it may shrink.
THUMB_GROW = (0.2, 1)

SKIN_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
ROLES = {"primary", "secondary", "tertiary", "onSurface", "onSurfaceVariant"}
HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")
ASSET = re.compile(r"^assets/[A-Za-z0-9_.-]{1,64}\.(png|webp)$")
LOTTIE_ASSET = re.compile(r"^assets/[A-Za-z0-9_.-]{1,64}\.json$")
PREVIEW_PATH = re.compile(r"^(?:preview/)?[A-Za-z0-9_-][A-Za-z0-9_.-]{0,63}\.(png|webp)$")

KNOWN_PARTS = ("seekbar",)
PREVIEW_SIZES = {
    "seekbar": (800, 320),
}
SKIN_TOP_KEYS = {
    "schema",
    "id",
    "version",
    "name",
    "author",
    "license",
    "description",
    "preview",
    *KNOWN_PARTS,
}

WAVE = {
    "density": {"loose", "mid", "dense"},
    "color": {"solid", "grad", "height"},
    "rest": {"dim", "outline", "hide"},
}
KIND_KEYS = {
    **{k: WAVE for k in ("bars", "dots", "line", "mirror")},
    "squig": {
        "amplitude": {"low", "mid", "high"},
        "wavelength": {"short", "mid", "long"},
        "motion": {"drift", "music", "still"},
        "thumb": {"bar", "dot", "none"},
    },
    "flat": {
        "thickness": {"thin", "mid", "thick"},
        "stroke": {"solid", "dots", "dashes"},
        "thumb": {"bar", "dot", "none"},
        "color": {"solid", "grad"},
    },
    "strands": {
        "count": "int:2..4",
        "amplitude": {"low", "mid", "high"},
        "motion": {"drift", "music", "still"},
        "thumb": {"bar", "dot", "none"},
        "color": {"solid", "grad", "perStrand"},
        "pinch": "bool",
    },
}
SEEKBAR_TOP_KEYS = {"track", "colors", "baseline", "glow", "thumb", "emitter"}
MOTION_KEYS = {*THUMB_MOTION, "pulse", "grow"}
SPRITE_KEYS = {"image", "frames", "fps", "size", "anchor", "tint", "paused", "loop"} | MOTION_KEYS
LOTTIE_KEYS = {"lottie", "size", "anchor", "recolor", "paused"} | MOTION_KEYS
EMITTER_KEYS = {"image", "tint", "size", "rate", "life", "velocity", "spin", "fade", "follow", "area"}
SCENE_KEYS = {"kind", "rest", "played", "tileWidth", "restTint"}


class Problem(Exception):
    pass


def bad(path: str, why: str) -> None:
    raise Problem(f"{path}: {why}")


def is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _no_dup_pairs(items):
    d = {}
    for k, v in items:
        if k in d:
            bad(k, "duplicate JSON key")
        d[k] = v
    return d


def _no_const(name):
    bad("skin.json", f"non-JSON constant {name}")


def parse_manifest_bytes(data: bytes) -> dict:
    if len(data) > MAX_MANIFEST_BYTES:
        bad("skin.json", f"manifest is {len(data)} bytes (max {MAX_MANIFEST_BYTES} bytes / 256 KiB)")
    try:
        obj = json.loads(data.decode("utf-8"), object_pairs_hook=_no_dup_pairs, parse_constant=_no_const)
    except Problem:
        raise
    except (UnicodeDecodeError, ValueError, RecursionError) as e:
        bad("skin.json", f"invalid UTF-8 JSON: {e}")
    if not isinstance(obj, dict):
        bad("skin.json", "root must be a JSON object")
    return obj


def has_control_char(s: str) -> bool:
    for ch in s:
        code = ord(ch)
        if code < 0x20 or 0x7F <= code <= 0x9F or ch in ("\u2028", "\u2029"):
            return True
    return False


def check_text(path: str, v, min_len: int, max_len: int) -> None:
    if not isinstance(v, str):
        bad(path, "must be a string")
    if has_control_char(v):
        bad(path, "must be a single paragraph with no line breaks or control characters")
    if v != v.strip():
        bad(path, "must not have leading or trailing whitespace")
    if "  " in v:
        bad(path, "must not contain repeated spaces")
    if not (min_len <= len(v) <= max_len):
        bad(path, f"length must be {min_len}..{max_len} Unicode code points (got {len(v)})")


def colour(path: str, v) -> None:
    if isinstance(v, str) and (v in ROLES or HEX.match(v)):
        return
    bad(path, f"{v!r}: must be a theme role ({', '.join(sorted(ROLES))}) or #rrggbb")


def pair(path: str, v, lo: float, hi: float):
    if not isinstance(v, list) or len(v) != 2 or not all(is_num(x) for x in v):
        bad(path, "must be [a, b] numbers")
    if not all(lo <= x <= hi for x in v):
        bad(path, f"values must be {lo}..{hi}")
    return v


def range_pair(path: str, v, lo: float, hi: float) -> None:
    pair(path, v, lo, hi)
    if v[0] > v[1]:
        bad(path, "min must be <= max")


# ---- images: header only, like the app --------------------------------------------------------

def image_info(path: str, data: bytes) -> tuple[int, int]:
    """Return (width, height); refuse anything that is not a static PNG or WebP."""
    try:
        return _image_info(path, data)
    except (struct.error, IndexError):
        bad(path, "image header is truncated")


def _image_info(path: str, data: bytes) -> tuple[int, int]:
    ext = path.rsplit(".", 1)[-1].lower()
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
    if not (1 <= w <= MAX_IMAGE_SIDE and 1 <= h <= MAX_IMAGE_SIDE):
        bad(path, f"{w}x{h}: each side must be 1..{MAX_IMAGE_SIDE} px")
    return w, h


# ---- seekbar rules ----------------------------------------------------------------------------

def check_track(t, files: dict, used: set) -> None:
    if not isinstance(t, dict):
        bad("seekbar.track", "must be an object")
    kind = t.get("kind")
    if kind == "scene":
        check_scene(t, files, used)
        return
    if not isinstance(kind, str) or kind not in KIND_KEYS:
        bad("seekbar.track.kind", f"must be one of {sorted([*KIND_KEYS, 'scene'])}")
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
        elif not isinstance(v, str) or v not in rule:
            bad(f"seekbar.track.{k}", f"must be one of {sorted(rule)}")


def check_image_part(part: str, a: dict, files: dict, used: set, key: str = "image") -> tuple[int, int]:
    where = f"seekbar.{part}.{key}"
    img = a.get(key)
    if not isinstance(img, str) or not ASSET.match(img) or ".." in img:
        bad(where, "assets/<A-Za-z0-9_.->.png or .webp (name 1-64 chars)")
    if img not in files:
        bad(where, f"{img} is not in the package")
    used.add(img)
    data = files[img]
    if len(data) > MAX_ASSET_IMAGE_BYTES:
        bad(where, "image file is larger than 512 KiB")
    return image_info(img, data)


def check_scene(t: dict, files: dict, used: set) -> None:
    for k in t:
        if k not in SCENE_KEYS:
            bad(f"seekbar.track.{k}", "not a key of kind scene")
    rest = check_image_part("track", t, files, used, "rest")
    played = check_image_part("track", t, files, used, "played")
    if rest != played:
        bad("seekbar.track.played", f"{played[0]}x{played[1]} px, but rest is {rest[0]}x{rest[1]} px")
    lo, hi = SCENE_TILE_WIDTH
    tile = t.get("tileWidth")
    if not is_num(tile) or not lo <= tile <= hi:
        bad("seekbar.track.tileWidth", f"required number {lo}..{hi} (dp)")
    w, h = rest
    # One pixel of rounding in the width, then 2 % of the tile's aspect.
    want = h * tile / BAND_HEIGHT
    if abs(w - want) > max(1.0, want * 0.02):
        bad("seekbar.track.tileWidth", f"{w}x{h} px is not {tile} x {BAND_HEIGHT}; expected about {round(want)}x{h} px")
    if "restTint" in t:
        colour("seekbar.track.restTint", t["restTint"])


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
    if not (th["size"][0] <= 32 and th["size"][1] <= 32):
        bad("seekbar.thumb.size", "thumb at most 32 x 32 (particles may be up to 64)")
    for key, ranges in THUMB_MOTION.items():
        if key not in th:
            continue
        v = th[key]
        if not isinstance(v, list) or len(v) != 2 or not all(
            is_num(x) and lo <= x <= hi for x, (lo, hi) in zip(v, ranges)
        ):
            (a, b), (c, d) = ranges
            bad(f"seekbar.thumb.{key}", f"must be [{a}..{b}, {c}..{d} seconds]")
    lo, hi = THUMB_PULSE
    if "pulse" in th and not (is_num(th["pulse"]) and lo <= th["pulse"] <= hi):
        bad("seekbar.thumb.pulse", f"number {lo}..{hi}")
    if "grow" in th:
        pair("seekbar.thumb.grow", th["grow"], *THUMB_GROW)
    if lottie:
        src = th["lottie"]
        if not isinstance(src, str) or not LOTTIE_ASSET.match(src) or ".." in src:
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
            where = {
                "recolor": "seekbar.thumb.recolor",
                "paused": "seekbar.thumb.paused",
            }.get(token, "seekbar.thumb.lottie")
            bad(where, f"Lottie rule {token}: {lottie_rules.REASONS[token]}")
        return
    w, _ = check_image_part("thumb", th, files, used)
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
    if "loop" in th:
        loop = th["loop"]
        if (not isinstance(loop, list) or len(loop) != 2 or not all(map(is_int, loop))
                or not 0 <= loop[0] <= loop[1] <= frames - 1):
            bad("seekbar.thumb.loop", f"[first, last] frame, 0..{frames - 1}")


def check_emitter(em, files: dict, used: set) -> None:
    if not isinstance(em, dict):
        bad("seekbar.emitter", "must be an object")
    for k in em:
        if k not in EMITTER_KEYS:
            bad(f"seekbar.emitter.{k}", "unknown key")
    check_image_part("emitter", em, files, used)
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
    if "follow" in em and em["follow"] != "music":
        bad("seekbar.emitter.follow", 'must be "music"')
    if "area" in em and em["area"] != "bar":
        bad("seekbar.emitter.area", 'must be "bar"')


def check_seekbar(s, files: dict, used: set) -> None:
    if not isinstance(s, dict):
        bad("seekbar", "must be an object")
    for k in s:
        if k not in SEEKBAR_TOP_KEYS:
            bad(f"seekbar.{k}", "unknown key")
    if "track" not in s:
        bad("seekbar.track", "required")
    check_track(s["track"], files, used)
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
    if "thumb" in s:
        check_thumb(s["thumb"], files, used)
    if "emitter" in s:
        check_emitter(s["emitter"], files, used)


def thumb_reach(s: dict) -> tuple[float, float]:
    """(top, bottom) the thumb can cover in the 72 dp band, motion included, at its largest size.

    The app turns a thumb about its anchor and lifts it upwards when it bounces.
    """
    th = s["thumb"]
    w, h = (side * max(th.get("grow", [1, 1])) for side in th["size"])
    ax, ay = th.get("anchor", [0.5, 0.5])
    line = BAND_HEIGHT * s.get("baseline", 0.5)
    angle = math.radians(th.get("sway", [0, 1])[0])
    ys = [
        (x - ax * w) * math.sin(a) + (y - ay * h) * math.cos(a)
        for a in (-angle, 0, angle)
        for x in (0, w)
        for y in (0, h)
    ]
    bob = th.get("bob", [0, 1])[0]
    bounce = th.get("bounce", [0, 1])[0]
    return line + min(ys) - bob - bounce, line + max(ys) + bob


def seekbar_warnings(s: dict) -> list[str]:
    """Things that load but look wrong. [s] must already have passed check_seekbar."""
    out: list[str] = []
    track = s["track"]
    if track["kind"] == "scene":
        tile = track["tileWidth"]
        for band in PHONE_BAND_WIDTHS:
            stretch = band / max(1, math.floor(band / tile + 0.5)) / tile - 1
            if abs(stretch) > MAX_TILE_STRETCH:
                out.append(
                    f"seekbar.track.tileWidth: a {tile} dp tile is stretched {stretch:+.0%} on a {band} dp bar"
                )
                break
        if "thumb" not in s:
            out.append("seekbar.thumb: a scene without a thumb does not show where the playhead is")
    if "thumb" in s:
        top, bottom = thumb_reach(s)
        # Half a dp of slack: baselines are written with two decimals.
        if top < -0.5 or bottom > BAND_HEIGHT + 0.5:
            out.append(
                f"seekbar.thumb: the thumb reaches {top:.1f}..{bottom:.1f} of the {BAND_HEIGHT} dp band"
            )
    em = s.get("emitter", {})
    if "area" in em and not em.get("fade", False):
        # Born on one edge of the band: without fading it must leave by the other one.
        lo, hi = em["velocity"]["y"]
        travel = (0 if lo <= 0 <= hi else min(abs(lo), abs(hi))) * em["life"][0]
        if travel < BAND_HEIGHT + em["size"][1] / 2:
            out.append(
                f"seekbar.emitter: a particle that does not fade can vanish after {travel:.0f} dp, "
                f"inside the {BAND_HEIGHT} dp band"
            )
    return out


# ---- preview & manifest -----------------------------------------------------------------------

def _check_preview_image(field: str, part: str, rel, files: dict, used: set) -> None:
    if not isinstance(rel, str) or not PREVIEW_PATH.match(rel) or ".." in rel:
        bad(field, "relative .webp or .png path (optionally under preview/)")
    if rel not in files:
        bad(field, f"{rel} is not in the package")
    used.add(rel)
    data = files[rel]
    if len(data) > MAX_PREVIEW_BYTES:
        bad(
            field,
            f"{rel} is {len(data)} bytes (max {MAX_PREVIEW_BYTES} bytes / 100 KiB)",
        )
    w, h = image_info(rel, data)
    want_w, want_h = PREVIEW_SIZES[part]
    if (w, h) != (want_w, want_h):
        bad(field, f"{rel} is {w}x{h} px, expected {want_w}x{want_h} px")


def check_preview(pv, parts: list[str], files: dict, used: set) -> None:
    if not isinstance(pv, dict):
        bad("preview", "required object")
    for k in pv:
        if k not in parts:
            bad(f"preview.{k}", "unknown preview part")
    for part in parts:
        if part not in pv:
            bad(f"preview.{part}", "required")
        entry = pv[part]
        if isinstance(entry, str):
            _check_preview_image(f"preview.{part}", part, entry, files, used)
        elif isinstance(entry, dict):
            for mode in entry:
                if mode not in ("light", "dark"):
                    bad(f"preview.{part}.{mode}", "unknown key (expected light or dark)")
            for mode in ("light", "dark"):
                if mode not in entry:
                    bad(f"preview.{part}.{mode}", "required")
                _check_preview_image(f"preview.{part}.{mode}", part, entry[mode], files, used)
        else:
            bad(f"preview.{part}", 'must be a path string or {"light": "...", "dark": "..."} object')


def validate(
    skin_id: str,
    manifest: dict,
    files: dict[str, bytes],
    expected_part: str | None = None,
) -> list[str]:
    """Validate one skin package in memory. Returns sorted list of parts; raises Problem."""
    if not isinstance(manifest, dict):
        bad("skin.json", "must be a JSON object")
    if "skin.json" in files and len(files["skin.json"]) > MAX_MANIFEST_BYTES:
        bad(
            "skin.json",
            f"manifest is {len(files['skin.json'])} bytes (max {MAX_MANIFEST_BYTES} bytes / 256 KiB)",
        )

    for k in manifest:
        if k not in SKIN_TOP_KEYS:
            bad(k, "unknown key")

    if not is_int(manifest.get("schema")) or manifest["schema"] != 1:
        bad("schema", "must be 1")

    mid = manifest.get("id")
    if not isinstance(mid, str) or not SKIN_ID.match(mid):
        bad("id", "lowercase letters, digits, hyphens or underscores (1..64 chars)")
    if mid != skin_id:
        bad("id", f"{mid!r} does not match folder name {skin_id!r}")

    ver = manifest.get("version")
    if not is_int(ver) or not (1 <= ver <= MAX_VERSION):
        bad("version", f"integer 1..{MAX_VERSION}")

    check_text("name", manifest.get("name"), 1, 40)
    check_text("author", manifest.get("author"), 1, 40)
    check_text("license", manifest.get("license"), 1, 64)
    if "description" in manifest:
        check_text("description", manifest["description"], 0, 200)

    parts = [p for p in KNOWN_PARTS if p in manifest]
    if not parts:
        bad("skin.json", f"must define at least one skin part ({', '.join(KNOWN_PARTS)})")
    if expected_part is not None:
        if expected_part not in KNOWN_PARTS:
            bad(expected_part, f"unknown skin part folder (expected one of {', '.join(KNOWN_PARTS)})")
        if expected_part not in parts:
            bad(expected_part, f"folder is src/{expected_part}/{skin_id} but key {expected_part!r} is missing")

    if any(n.endswith(".js") for n in files):
        bad("package", "skins carry no code (.js files are not allowed)")

    used: set[str] = {"skin.json"}
    check_preview(manifest.get("preview"), parts, files, used)
    if "seekbar" in manifest:
        check_seekbar(manifest["seekbar"], files, used)

    for n in sorted(files):
        if n not in used:
            bad(n, "unreferenced file in skin package")

    unpacked = sum(len(b) for b in files.values())
    if unpacked > MIB:
        bad("package", f"unpacked size {unpacked} bytes exceeds 1 MiB")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for n in sorted(files):
            z.writestr(n, files[n])
    if buf.tell() > MIB:
        bad("package", f"zip size {buf.tell()} bytes exceeds 1 MiB")

    return parts


def discover_skin_dirs(src_dir: pathlib.Path = SRC_DIR) -> list[tuple[str, pathlib.Path]]:
    """Return sorted list of (part_folder, skin_dir) for every src/<part>/<id>/skin.json."""
    if not src_dir.is_dir():
        raise SystemExit(f"No {src_dir} directory found")
    found: list[tuple[str, pathlib.Path]] = []
    for part_dir in sorted(src_dir.iterdir()):
        if not part_dir.is_dir() or part_dir.name.startswith("."):
            continue
        for skin_dir in sorted(part_dir.iterdir()):
            if not skin_dir.is_dir() or skin_dir.name.startswith("."):
                continue
            if not (skin_dir / "skin.json").is_file():
                raise SystemExit(f"{skin_dir.relative_to(src_dir.parent)}: skin.json not found")
            found.append((part_dir.name, skin_dir))
    if not found:
        raise SystemExit(f"No skins found under {src_dir}")
    return found


def check_skin_dir(skin_dir: pathlib.Path, expected_part: str | None = None) -> tuple[dict, list[str]]:
    skin_id = skin_dir.name
    manifest_path = skin_dir / "skin.json"
    if not manifest_path.is_file():
        raise Problem(f"{skin_id}: skin.json not found")
    files = {
        f.relative_to(skin_dir).as_posix(): f.read_bytes()
        for f in sorted(skin_dir.rglob("*"))
        if f.is_file()
    }
    manifest = parse_manifest_bytes(files["skin.json"])
    parts = validate(skin_id, manifest, files, expected_part=expected_part)
    return manifest, parts


def check_all(src_dir: pathlib.Path = SRC_DIR, quiet: bool = False) -> list[tuple[pathlib.Path, dict, list[str]]]:
    entries = discover_skin_dirs(src_dir)
    seen_ids: dict[str, pathlib.Path] = {}
    results: list[tuple[pathlib.Path, dict, list[str]]] = []
    for part_name, skin_dir in entries:
        skin_id = skin_dir.name
        if skin_id in seen_ids:
            raise SystemExit(f"{skin_id}: duplicate skin id (already in {seen_ids[skin_id]})")
        seen_ids[skin_id] = skin_dir
        try:
            manifest, parts = check_skin_dir(skin_dir, expected_part=part_name)
        except Problem as e:
            raise SystemExit(f"{skin_id}: {e}")
        results.append((skin_dir, manifest, parts))
        if not quiet:
            print(f"ok {skin_id}")
            if "seekbar" in manifest:
                for w in seekbar_warnings(manifest["seekbar"]):
                    print(f"warning {skin_id}: {w}")
    results.sort(key=lambda item: item[1]["id"])
    return results


def main(argv: list[str] | None = None) -> None:
    args = sys.argv[1:] if argv is None else argv
    src_dir = pathlib.Path(args[0]) if args else SRC_DIR
    results = check_all(src_dir)
    print(f"\nAll {len(results)} skin(s) passed validation.")


if __name__ == "__main__":
    main()
