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
import unicodedata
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

# \Z, not $: Python lets $ match before a newline at the end, the app does not.
SKIN_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}\Z")
ROLES = {"primary", "secondary", "tertiary", "onSurface", "onSurfaceVariant"}
HEX = re.compile(r"^#[0-9A-Fa-f]{6}\Z")
ASSET = re.compile(r"^assets/[A-Za-z0-9_.-]{1,64}\.(png|webp)\Z")
LOTTIE_ASSET = re.compile(r"^assets/[A-Za-z0-9_.-]{1,64}\.json\Z")
PREVIEW_PATH = re.compile(r"^(?:preview/)?[A-Za-z0-9_-][A-Za-z0-9_.-]{0,63}\.(png|webp)\Z")

KNOWN_PARTS = ("seekbar", "lyrics")
PREVIEW_SIZES = {
    "seekbar": (800, 320),
    "lyrics": (800, 320),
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

# `lyrics`, as the app's lyrics_spec_read.dart reads it.
# The names the app's LyricsSkinFont knows; packages bring no font files of their own.
LYRICS_FONTS = set(pathlib.Path(__file__).with_name("lyrics_fonts.txt").read_text(encoding="utf-8").split())
FONT_FILES = (".ttf", ".otf", ".ttc", ".woff", ".woff2")
# kind -> (its own keys besides kind and font, the colours it draws)
LYRICS_KINDS = {
    "chat": ({"colors"}, {"primary", "secondary"}),
    "route": ({"colors", "align"}, {"primary"}),
    "list": ({"align", "reveal", "past", "upcoming", "gap", "activeLine", "activeWord", "statement",
              "comment", "functions", "numbers", "caret", "texture", "glow", "pictures", "colors", "ball",
              "dark", "scene"}, set()),
    "dialog": ({"colors", "dark", "frame", "mark", "portrait", "scene", "corners"}, set()),
}
LYRICS_ALIGNS = ("start", "center")
# `list`, as the app's lyrics_list_read.dart and lyrics_spec.dart. The app drops a wrong value or a key
# that does not go with the others and warns; here it is an error.
LIST_CHOICES = {
    "reveal": ("sweep", "type", "bounce"),
    "past": ("dim", "hide"),
    "upcoming": ("dim", "hide"),
    "gap": ("notes", "dots"),
    "activeLine": ("fill", "band", "marker", "fade", "none"),
    "texture": ("halo", "scanlines", "ruled", "guides", "dots"),
}
# Keys, textures and colours that say something only about typed words.
TYPED_KEYS = ("statement", "functions", "comment", "numbers", "caret", "pictures")
TYPED_TEXTURES = ("ruled", "guides")
TYPED_COLOURS = ("artist", "function", "code")
LIST_FIXED_COLOURS = ("background", "text", "line", "pattern")
LIST_SIDE_COLOURS = ("primary", "comment", *TYPED_COLOURS)
# The only keys beside a scene, and the only keys inside it.
SCENE_SKIN_KEYS = ("kind", "font", "scene", "align", "reveal", "colors", "dark")
LYRICS_SCENE_KEYS = ("rest", "played", "tileHeight", "restTint")
WORD_MARKS = ("none", "pill", "underline")
CODE_CARETS = ("bar", "block", "underline")
CODE_STATEMENT_CAP, CODE_HEAD_CAP, CODE_COMMENT_CAP = 48, 32, 16
CODE_FUNCTION_CAP, CODE_FUNCTION_LETTERS, CODE_PICTURE_CAP = 16, 12, 6
CODE_IMAGE_SIDE, CODE_GLOW_CAP = 96, 8
CODE_TEXT_CONTRAST, CODE_SIDE_CONTRAST = 4.5, 3
# `dialog`, as the app's lyrics_dialog_read.dart, lyrics_dialog_spec.dart and lyrics_skin_part.dart.
DIALOG_COLOURS = ("background", "text", "primary", "secondary")
DIALOG_ROW_ALPHA = 0.86
DIALOG_FRAME_SIDE, DIALOG_MARK_SIDE, DIALOG_SCENE_SIZE = 384, 96, (1440, 1560)
DIALOG_LAYER_CAP = 2
DIALOG_SLICE, DIALOG_SLICE_DEFAULT, DIALOG_INSET, DIALOG_DRIFT = (8, 40), 18, (0, 16), (-8, 8)
DIALOG_CELLS = (8, 48)
DIALOG_BOB = ((0, 6), (1, 8))
DIALOG_EDGES = ("stretch", "repeat")
DIALOG_CORNERS = ("round", "square")
DIALOG_PLACES = ("inside", "above", "stand")
DIALOG_SHAPES = ("square", "round", "arch", "soft")
RIGHT_TO_LEFT = re.compile("[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]")
# The scene strip is this wide; one tile is tileHeight high.
LYRICS_SCENE_WIDTH = 168
LYRICS_TILE_HEIGHT = (240, 480)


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


def check_image_part(prefix: str, a: dict, files: dict, used: set, key: str = "image") -> tuple[int, int]:
    where = f"{prefix}.{key}"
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


def check_picture_pair(prefix: str, t: dict, files: dict, used: set) -> tuple[int, int]:
    """The `rest` and `played` pictures of a scene: both there and of one pixel size."""
    rest = check_image_part(prefix, t, files, used, "rest")
    played = check_image_part(prefix, t, files, used, "played")
    if rest != played:
        bad(f"{prefix}.played", f"{played[0]}x{played[1]} px, but rest is {rest[0]}x{rest[1]} px")
    return rest


def check_aspect(where: str, px: tuple[int, int], dp: tuple) -> None:
    w, h = px
    # One pixel of rounding in the width, then 2 % of the tile's aspect.
    want = h * dp[0] / dp[1]
    if abs(w - want) > max(1.0, want * 0.02):
        bad(where, f"{w}x{h} px is not {dp[0]} x {dp[1]}; expected about {round(want)}x{h} px")


def check_scene(t: dict, files: dict, used: set) -> None:
    for k in t:
        if k not in SCENE_KEYS:
            bad(f"seekbar.track.{k}", "not a key of kind scene")
    px = check_picture_pair("seekbar.track", t, files, used)
    lo, hi = SCENE_TILE_WIDTH
    tile = t.get("tileWidth")
    if not is_num(tile) or not lo <= tile <= hi:
        bad("seekbar.track.tileWidth", f"required number {lo}..{hi} (dp)")
    check_aspect("seekbar.track.tileWidth", px, (tile, BAND_HEIGHT))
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
    w, _ = check_image_part("seekbar.thumb", th, files, used)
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
    check_image_part("seekbar.emitter", em, files, used)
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


# ---- list skin rules --------------------------------------------------------------------------

def _luminance(rgb: int) -> float:
    def linear(c: int) -> float:
        c /= 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * linear(rgb >> 16 & 0xFF) + 0.7152 * linear(rgb >> 8 & 0xFF) + 0.0722 * linear(rgb & 0xFF)


def contrast(a: int, b: int) -> float:
    la, lb = _luminance(a), _luminance(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def _blend(over: int, alpha: float, under: int) -> int:
    out = 0
    for shift in (16, 8, 0):
        # Half up, as Dart rounds.
        out |= int((over >> shift & 0xFF) * alpha + (under >> shift & 0xFF) * (1 - alpha) + 0.5) << shift
    return out


def check_code_text(path: str, v, cap: int) -> None:
    if not isinstance(v, str):
        bad(path, "must be a string")
    # The app strips control and format characters; unpaired surrogates and right-to-left it refuses.
    if any(unicodedata.category(c) in ("Cc", "Cf", "Cs", "Zl", "Zp") for c in v) or RIGHT_TO_LEFT.search(v):
        bad(path, "must not contain control, direction or right-to-left characters")
    if v != v.strip():
        bad(path, "must not have leading or trailing whitespace")
    if len(v) > cap:
        bad(path, f"at most {cap} characters (got {len(v)})")
    if v.count("{text}") != 1:
        bad(path, "must hold {text} exactly once")


def check_statement(v) -> None:
    path = "lyrics.statement"
    check_code_text(path, v, CODE_STATEMENT_CAP)
    before, after = v.split("{text}")
    if len(before) > CODE_HEAD_CAP:
        bad(path, f"at most {CODE_HEAD_CAP} characters before {{text}} (got {len(before)})")
    around = f"{before}\n{after}"
    rest = re.sub(r"\{(artist|fn)\}", "", around)
    if "{" in rest or "}" in rest:
        bad(path, "no braces other than {text}, {artist} and {fn}")
    if around.count("{artist}") > 1:
        bad(path, "{artist} at most once")
    if around.count("{fn}") > 2:
        bad(path, "{fn} at most twice")


def _hex_int(path: str, v) -> int:
    if not isinstance(v, str) or not HEX.match(v):
        bad(path, f"{v!r}: must be #rrggbb")
    return int(v[1:], 16)


def check_list_colours(path: str, c: dict, active_line: str, texture: str | None, bounces: bool) -> tuple:
    """One theme with a ground of its own, each colour against every ground it can stand on.

    Returns the grounds of the words (without the texture) and the words' colour.
    """
    stops = c["background"] if isinstance(c["background"], list) else [c["background"]]
    if not 1 <= len(stops) <= 3:
        bad(f"{path}.background", "1 to 3 colours")
    stops = [_hex_int(f"{path}.background", v) for v in stops]
    fixed = {k: _hex_int(f"{path}.{k}", c[k]) for k in ("text", "line", "pattern") if k in c}
    # Nothing marks the line then, so no words stand on its colour.
    if active_line == "none":
        fixed.pop("line", None)

    # Each stop and seven points on the way to the next.
    bare = []
    for i, stop in enumerate(stops):
        if i:
            bare += [_blend(stop, k / 8, stops[i - 1]) for k in range(1, 8)]
        bare.append(stop)
    patterned = []
    if texture not in (None, "guides") and "pattern" in fixed:
        density = 0.34 if texture == "halo" else 1
        patterned = [_blend(fixed["pattern"], density, under) for under in bare]
    line = [fixed["line"]] if "line" in fixed else []
    grounds = bare + line + patterned

    def need(key: str, rgb: int, on: list[int], least: float) -> None:
        worst = min(contrast(rgb, g) for g in on)
        if worst < least:
            bad(f"{path}.{key}", f"contrast {worst:.2f}:1, needs {least}:1 on its grounds")

    if "text" in fixed:
        words = fixed["text"]
        need("text", words, grounds, CODE_TEXT_CONTRAST)
    else:
        words = max((0x000000, 0xFFFFFF), key=lambda ink: min(contrast(ink, g) for g in grounds))
        if min(contrast(words, g) for g in grounds) < CODE_TEXT_CONTRAST:
            bad(f"{path}.background", f"neither black nor white reads {CODE_TEXT_CONTRAST}:1 on every ground")
    # Under a marker only the words stand on the line's colour.
    beside = bare + ([] if active_line == "marker" else line) + patterned
    for k in LIST_SIDE_COLOURS:
        v = c.get(k)
        # A theme role is not known here; the app measures it when drawing.
        if not isinstance(v, str) or not HEX.match(v):
            continue
        rgb = int(v[1:], 16)
        if k == "primary":
            # A bouncing ball also crosses the sung line's colour.
            need(k, rgb, bare + (line if bounces else []), CODE_SIDE_CONTRAST)
        else:
            need(k, rgb, beside, CODE_TEXT_CONTRAST if k == "comment" else CODE_SIDE_CONTRAST)
    return bare + line, words


def check_word(word: dict, theme: tuple | None, primary) -> None:
    """The colours of the word being sung, as the app's activeWordColours.

    [theme] is (grounds, words) of a theme with a ground of its own, else None; [primary] its accent.
    """
    rgb = lambda v: int(v[1:], 16) if isinstance(v, str) and HEX.match(v) else None
    color, mark_color, accent = rgb(word.get("color")), rgb(word.get("markColor")), rgb(primary)
    mark = word.get("mark", "none")
    grounds, words = theme if theme else ([], 0x000000)

    def reads(ink: int, on: list[int]) -> bool:
        return all(contrast(ink, g) >= CODE_TEXT_CONTRAST for g in on)

    def fail(key: str, why: str) -> None:
        bad(f"lyrics.activeWord.{key}", why)

    if mark == "pill":
        # A theme role is not known here: the pill is then the accent, else the words.
        fill = next(v for v in (mark_color, accent, words) if v is not None)
        if color is None or reads(color, [fill]):
            return
        if mark_color is not None:
            fail("markColor", f"color does not read {CODE_TEXT_CONTRAST}:1 on it")
        if accent is not None:
            fail("color", f"does not read {CODE_TEXT_CONTRAST}:1 on the pill")
        return
    # Without a ground of the skin's own only a pill's is known.
    if not theme:
        return
    if mark == "underline" and mark_color is not None and min(contrast(mark_color, g) for g in grounds) < CODE_SIDE_CONTRAST:
        fail("markColor", f"contrast under {CODE_SIDE_CONTRAST}:1 on the grounds of the words")
    if color is not None and not reads(color, grounds):
        fail("color", f"does not read {CODE_TEXT_CONTRAST}:1 on the grounds of the words")


def _check_code_image(path: str, img, files: dict, used: set) -> None:
    w, h = check_image_part(path.rsplit(".", 1)[0], {"image": img}, files, used)
    if w > CODE_IMAGE_SIDE or h > CODE_IMAGE_SIDE:
        bad(path, f"{img} is {w}x{h}, each side must be at most {CODE_IMAGE_SIDE} px")


def check_list(s: dict, files: dict, used: set) -> None:
    for key, allowed in LIST_CHOICES.items():
        if key in s and s[key] not in allowed:
            bad(f"lyrics.{key}", f"must be one of {list(allowed)}")
    typed = s.get("reveal") == "type"
    bounces = s.get("reveal") == "bounce"
    if "ball" in s and not bounces:
        bad("lyrics.ball", 'needs "reveal": "bounce"')
    if not typed:
        for key in TYPED_KEYS:
            if key in s:
                bad(f"lyrics.{key}", 'needs "reveal": "type"')
        if s.get("texture") in TYPED_TEXTURES:
            bad("lyrics.texture", f'{s["texture"]} needs "reveal": "type"')
    else:
        if "gap" in s:
            bad("lyrics.gap", 'does not go with "reveal": "type"')
        if s.get("align") == "center":
            bad("lyrics.align", 'center does not go with "reveal": "type"')

    if "numbers" in s and not isinstance(s["numbers"], bool):
        bad("lyrics.numbers", "must be a boolean")
    if "glow" in s and not (is_num(s["glow"]) and 0 <= s["glow"] <= CODE_GLOW_CAP):
        bad("lyrics.glow", f"number 0..{CODE_GLOW_CAP}")
    if "statement" in s:
        check_statement(s["statement"])
    if "comment" in s:
        check_code_text("lyrics.comment", s["comment"], CODE_COMMENT_CAP)
    if "functions" in s:
        names = s["functions"]
        if not isinstance(names, list) or not 1 <= len(names) <= CODE_FUNCTION_CAP:
            bad("lyrics.functions", f"a list of 1 to {CODE_FUNCTION_CAP} names")
        for n in names:
            if (not isinstance(n, str) or not 1 <= len(n) <= CODE_FUNCTION_LETTERS
                    or any(unicodedata.category(c)[0] not in "LMN" for c in n) or RIGHT_TO_LEFT.search(n)):
                bad("lyrics.functions", f"{n!r}: 1 to {CODE_FUNCTION_LETTERS} letters or digits, left to right")

    dark = _object("lyrics.dark", s.get("dark", {}), ("colors",))
    themes = {}
    for path, value in (("lyrics.colors", s.get("colors", {})), ("lyrics.dark.colors", dark.get("colors", {}))):
        themes[path] = _object(path, value, LIST_FIXED_COLOURS + LIST_SIDE_COLOURS)
        for k, v in value.items():
            if k in TYPED_COLOURS and not typed:
                bad(f"{path}.{k}", 'needs "reveal": "type"')
            if k in LIST_SIDE_COLOURS:
                colour(f"{path}.{k}", v)
    light, night = themes.values()
    merged = {**light, **night}
    active_line, texture = s.get("activeLine", "fill"), s.get("texture")

    def read(path: str, own: dict, c: dict) -> tuple | None:
        if "background" in c:
            return check_list_colours(path, c, active_line, texture, bounces)
        # `primary` alone stands on the ground of the cover.
        if set(own) - {"primary"}:
            bad(f"{path}.background", "required once a skin sets a colour other than primary")
        return None

    grounds = [(read("lyrics.colors", light, light), light.get("primary"))]
    if night:
        theme = read("lyrics.dark.colors", night, merged)
        grounds.append((theme, merged.get("primary")) if theme else grounds[0])

    if "activeWord" in s:
        word = _object("lyrics.activeWord", s["activeWord"], ("color", "mark", "markColor"))
        if "mark" in word and word["mark"] not in WORD_MARKS:
            bad("lyrics.activeWord.mark", f"must be one of {list(WORD_MARKS)}")
        for k in ("color", "markColor"):
            if k in word:
                colour(f"lyrics.activeWord.{k}", word[k])
        if "markColor" in word and word.get("mark", "none") == "none":
            bad("lyrics.activeWord.markColor", "needs a mark: pill or underline")
        for theme, primary in grounds:
            check_word(word, theme, primary if theme else light.get("primary"))

    if "caret" in s:
        caret = s["caret"]
        if isinstance(caret, dict):
            if set(caret) != {"image"}:
                bad("lyrics.caret", 'must be {"image": "assets/..."}')
            _check_code_image("lyrics.caret.image", caret["image"], files, used)
        elif caret not in CODE_CARETS:
            bad("lyrics.caret", f"must be one of {list(CODE_CARETS)} or an image")
    if "ball" in s and s["ball"] != "dot":
        ball = s["ball"]
        if not isinstance(ball, dict) or set(ball) != {"image"}:
            bad("lyrics.ball", 'must be "dot" or {"image": "assets/..."}')
        _check_code_image("lyrics.ball.image", ball["image"], files, used)
    if "pictures" in s:
        pictures = s["pictures"]
        if not isinstance(pictures, list) or len(pictures) > CODE_PICTURE_CAP:
            bad("lyrics.pictures", f"a list of at most {CODE_PICTURE_CAP} images")
        for img in pictures:
            _check_code_image("lyrics.pictures.image", img, files, used)


def _object(path: str, v, keys) -> dict:
    if not isinstance(v, dict):
        bad(path, "must be an object")
    for k in v:
        if k not in keys:
            bad(f"{path}.{k}", "unknown key")
    return v


def check_dialog_colours(path: str, c: dict) -> None:
    """One theme: the words on the box and on rows over any scene, the accents on the box."""
    if "background" not in c:
        bad(f"{path}.background", "required once a skin sets a colour")
    back = _hex_int(f"{path}.background", c["background"])
    if "text" in c:
        text = _hex_int(f"{path}.text", c["text"])
        grounds = [back, _blend(back, DIALOG_ROW_ALPHA, 0x000000), _blend(back, DIALOG_ROW_ALPHA, 0xFFFFFF)]
        # On a middle grey nothing reads over every scene: the app then draws the rows solid.
        if not any(min(contrast(ink, g) for g in grounds) >= CODE_TEXT_CONTRAST for ink in (0, 0xFFFFFF, text)):
            grounds = [back]
        worst = min(contrast(text, g) for g in grounds)
        if worst < CODE_TEXT_CONTRAST:
            bad(f"{path}.text", f"contrast {worst:.2f}:1, needs {CODE_TEXT_CONTRAST}:1 on its grounds")
    for k in ("primary", "secondary"):
        if k not in c:
            continue
        colour(f"{path}.{k}", c[k])
        # A theme role is not known here; the app measures it when drawing.
        if HEX.match(c[k]) and contrast(int(c[k][1:], 16), back) < CODE_SIDE_CONTRAST:
            bad(f"{path}.{k}", f"contrast under {CODE_SIDE_CONTRAST}:1 on the background")


def _dialog_image(prefix: str, a: dict, files: dict, used: set, width: int, height: int) -> tuple[int, int]:
    w, h = check_image_part(prefix, a, files, used)
    if w > width or h > height:
        bad(f"{prefix}.image", f"{a['image']} is {w}x{h}, at most {width}x{height} px")
    return w, h


def _check_dialog_frame(prefix: str, a: dict, slice_dp, files: dict, used: set) -> None:
    w, h = _dialog_image(prefix, a, files, used, DIALOG_FRAME_SIDE, DIALOG_FRAME_SIDE)
    # Two pixels to the dp: both corners of a side have to fit in it.
    if slice_dp * 4 >= min(w, h):
        bad(f"{prefix}.image", f"slice {slice_dp} needs a side over {slice_dp * 4} px, got {w}x{h}")


def _check_range(path: str, v, lo: float, hi: float) -> None:
    if not is_num(v) or not lo <= v <= hi:
        bad(path, f"number {lo}..{hi}")


def check_dialog(s: dict, files: dict, used: set) -> None:
    dark = _object("lyrics.dark", s.get("dark", {}), ("colors", "frame", "scene"))
    colors = _object("lyrics.colors", s.get("colors", {}), DIALOG_COLOURS)
    if colors:
        check_dialog_colours("lyrics.colors", colors)
    dark_colors = _object("lyrics.dark.colors", dark.get("colors", {}), DIALOG_COLOURS)
    if dark_colors:
        check_dialog_colours("lyrics.dark.colors", colors | dark_colors)

    if s.get("corners", "round") not in DIALOG_CORNERS:
        bad("lyrics.corners", f"must be one of {list(DIALOG_CORNERS)}")

    if "frame" in s:
        frame = _object("lyrics.frame", s["frame"], ("image", "slice", "edge", "inset"))
        slice_dp = frame.get("slice", DIALOG_SLICE_DEFAULT)
        _check_range("lyrics.frame.slice", slice_dp, *DIALOG_SLICE)
        _check_range("lyrics.frame.inset", frame.get("inset", 0), *DIALOG_INSET)
        if frame.get("edge", "stretch") not in DIALOG_EDGES:
            bad("lyrics.frame.edge", f"must be one of {list(DIALOG_EDGES)}")
        _check_dialog_frame("lyrics.frame", frame, slice_dp, files, used)
        if "frame" in dark:
            other = _object("lyrics.dark.frame", dark["frame"], ("image",))
            _check_dialog_frame("lyrics.dark.frame", other, slice_dp, files, used)
    elif "frame" in dark:
        bad("lyrics.dark.frame", "needs lyrics.frame")

    if "mark" in s:
        mark = _object("lyrics.mark", s["mark"], ("image", "bob", "spin"))
        _dialog_image("lyrics.mark", mark, files, used, DIALOG_MARK_SIDE, DIALOG_MARK_SIDE)
        if "bob" in mark:
            amount, seconds = pair("lyrics.mark.bob", mark["bob"], 0, 8)
            _check_range("lyrics.mark.bob", amount, *DIALOG_BOB[0])
            _check_range("lyrics.mark.bob", seconds, *DIALOG_BOB[1])
        if not isinstance(mark.get("spin", False), bool):
            bad("lyrics.mark.spin", "must be a boolean")

    if "portrait" in s:
        portrait = _object("lyrics.portrait", s["portrait"], ("place", "shape", "cells", "duotone", "hard"))
        for key, allowed in (("place", DIALOG_PLACES), ("shape", DIALOG_SHAPES)):
            if key in portrait and portrait[key] not in allowed:
                bad(f"lyrics.portrait.{key}", f"must be one of {list(allowed)}")
        cells = portrait.get("cells", 0)
        lo, hi = DIALOG_CELLS
        if not is_int(cells) or not (cells == 0 or lo <= cells <= hi):
            bad("lyrics.portrait.cells", f"0 or an integer {lo}..{hi}")
        if "duotone" in portrait:
            two = portrait["duotone"]
            if not isinstance(two, list) or len(two) != 2:
                bad("lyrics.portrait.duotone", "[dark, light]")
            for v in two:
                _hex_int("lyrics.portrait.duotone", v)
        if not isinstance(portrait.get("hard", False), bool):
            bad("lyrics.portrait.hard", "must be a boolean")

    layers = []
    if "scene" in s:
        layers = s["scene"]
        if not isinstance(layers, list) or not 1 <= len(layers) <= DIALOG_LAYER_CAP:
            bad("lyrics.scene", f"a list of 1 to {DIALOG_LAYER_CAP} layers")
        for layer in layers:
            _object("lyrics.scene", layer, ("image", "drift", "pixelated"))
            _dialog_image("lyrics.scene", layer, files, used, *DIALOG_SCENE_SIZE)
            _check_range("lyrics.scene.drift", layer.get("drift", 0), *DIALOG_DRIFT)
            if not isinstance(layer.get("pixelated", False), bool):
                bad("lyrics.scene.pixelated", "must be a boolean")
    if "scene" in dark:
        others = dark["scene"]
        if not isinstance(others, list) or len(others) > len(layers):
            bad("lyrics.dark.scene", "a list, at most one entry for each layer of lyrics.scene")
        for other in others:
            _object("lyrics.dark.scene", other, ("image",))
            _dialog_image("lyrics.dark.scene", other, files, used, *DIALOG_SCENE_SIZE)


# ---- lyrics rules -----------------------------------------------------------------------------

def check_lyrics(s, files: dict, used: set) -> None:
    if not isinstance(s, dict):
        bad("lyrics", "must be an object")
    kind = s.get("kind")
    if not isinstance(kind, str) or kind not in LYRICS_KINDS:
        bad("lyrics.kind", f"must be one of {sorted(LYRICS_KINDS)}")
    keys, inks = LYRICS_KINDS[kind]
    for k in s:
        if k not in keys | {"kind", "font"}:
            bad(f"lyrics.{k}", f"not a key of kind {kind}")
    font = s.get("font", "sans")
    if not isinstance(font, str) or font not in LYRICS_FONTS:
        bad("lyrics.font", f"must be one of {sorted(LYRICS_FONTS)}")
    if "align" in s and s["align"] not in LYRICS_ALIGNS:
        bad("lyrics.align", f"must be one of {list(LYRICS_ALIGNS)}")
    if kind == "list":
        if "scene" in s:
            check_lyrics_scene(s, files, used)
        else:
            check_list(s, files, used)
        return
    if kind == "dialog":
        check_dialog(s, files, used)
        return
    if "colors" in s:
        c = s["colors"]
        if not isinstance(c, dict):
            bad("lyrics.colors", "must be an object")
        for k, v in c.items():
            if k not in inks:
                bad(f"lyrics.colors.{k}", f"not a colour of kind {kind}")
            colour(f"lyrics.colors.{k}", v)


def check_lyrics_scene(s: dict, files: dict, used: set) -> None:
    """A `list` skin with pictures beside the lyrics: it draws its own rows."""
    for k in s:
        if k not in SCENE_SKIN_KEYS:
            bad(f"lyrics.{k}", "does not go with lyrics.scene")
    if s.get("reveal", "sweep") != "sweep":
        bad("lyrics.reveal", "only sweep goes with lyrics.scene")
    dark = _object("lyrics.dark", s.get("dark", {}), ("colors",))
    for path, value in (("lyrics.colors", s.get("colors", {})), ("lyrics.dark.colors", dark.get("colors", {}))):
        for k, v in _object(path, value, ("primary",)).items():
            colour(f"{path}.{k}", v)
    scene = _object("lyrics.scene", s["scene"], LYRICS_SCENE_KEYS)
    px = check_picture_pair("lyrics.scene", scene, files, used)
    lo, hi = LYRICS_TILE_HEIGHT
    tile = scene.get("tileHeight")
    if not is_num(tile) or not lo <= tile <= hi:
        bad("lyrics.scene.tileHeight", f"required number {lo}..{hi} (dp)")
    check_aspect("lyrics.scene.tileHeight", px, (LYRICS_SCENE_WIDTH, tile))
    if "restTint" in scene:
        colour("lyrics.scene.restTint", scene["restTint"])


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
    if any(n.lower().endswith(FONT_FILES) for n in files):
        bad("package", "skins carry no font files; pick a font of the app")

    used: set[str] = {"skin.json"}
    check_preview(manifest.get("preview"), parts, files, used)
    if "seekbar" in manifest:
        check_seekbar(manifest["seekbar"], files, used)
    if "lyrics" in manifest:
        check_lyrics(manifest["lyrics"], files, used)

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
