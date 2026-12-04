"""Lottie rules of a seekbar thumb: a port of the app's lottie_rules.dart (PR #204, commit 0a250bb4).

Pure stdlib. `check_lottie` returns the first broken rule as a reason token (the same
tokens as the app's LottieProblem) or None. One difference on purpose: the app re-encodes
the file after checking, this checker instead refuses a file with a repeated object key
(`duplicate-key`), because a repeated key can mean something else to another parser.
"""
import json

MAX_BYTES = 256 * 1024
MAX_DEPTH = 32
MAX_NODES = 20000
MAX_FRAMES = 300
MAX_SIDE = 1024
MAX_LAYERS = 20
MAX_STAR_POINTS = 64
MAX_RECOLOR = 8
MAX_NAME = 64
MAX_GRADIENT_STOPS = 16
MAX_EASINGS = 64
MAX_MAGNITUDE = 1e5

SHAPE_TYPES = {"gr", "sh", "rc", "el", "sr", "fl", "st", "gf", "gs", "tr", "tm"}
PROPERTY_KEYS = {"a", "k", "ix", "l", "p"}
KEYFRAME_KEYS = {"t", "s", "e", "i", "o", "h", "to", "ti"}
ROOT_KEYS = {"v", "fr", "ip", "op", "w", "h", "nm", "ddd", "assets", "fonts", "chars", "layers", "meta"}
LAYER_KEYS = {"ddd", "ind", "ty", "nm", "sr", "ks", "ao", "ip", "op", "st", "bm", "shapes", "parent",
              "cl", "ln", "hd", "ix", "mn", "cp"}
TRANSFORM_KEYS = {"o", "r", "p", "a", "s", "sk", "sa"}
SHAPE_COMMON = {"ty", "nm", "mn", "hd", "ix", "bm", "cl", "ln"}
SHAPE_KEYS = {
    "gr": {"it", "np", "cix"},
    "sh": {"ks", "d"},
    "rc": {"p", "s", "r", "d"},
    "el": {"p", "s", "d"},
    "sr": {"p", "r", "or", "os", "ir", "is", "pt", "sy", "d"},
    "fl": {"c", "o", "r"},
    "st": {"c", "o", "w", "lc", "lj", "ml", "ml2"},
    "gf": {"o", "r", "s", "e", "t", "g", "h", "a"},
    "gs": {"o", "w", "s", "e", "t", "g", "h", "a", "lc", "lj", "ml", "ml2"},
    "tr": {"p", "a", "s", "r", "o", "sk", "sa"},
    "tm": {"s", "e", "o", "m"},
}

# token -> the rule in author terms (used in messages)
REASONS = {
    "format": "not UTF-8 JSON object, repeated key, or over 256 KiB",
    "duplicate-key": "an object repeats a key",
    "depth": "nested deeper than 32",
    "nodes": "more than 20000 values",
    "frame-rate": "fr must be 1..60",
    "duration": "ip < op needed, at most 300 frames",
    "canvas": "w and h must be 1..1024",
    "3d": "ddd must be 0",
    "assets": "assets, fonts and chars must be empty",
    "layers": "1..20 layers",
    "layer-type": "layers must be null (3) or shape (4)",
    "matte": "no mattes (tt, td)",
    "effects": "no layer effects (ef)",
    "expression": "no expressions",
    "shape": "shape items: gr sh rc el sr fl st gf gs tr tm only",
    "star-points": "a star has at most 64 points",
    "layer-index": "every layer needs a unique integer ind",
    "parent": "parent must name an existing layer",
    "parent-cycle": "layers must not be each other's parent",
    "recolor": "at most 8 recolor names, each the nm of a group in the file (1..64 chars)",
    "paused": "paused frame must be inside 0..op-ip",
    "slots": "no slots or sid",
    "dash": "no dashed strokes",
    "gradient": "gradient stop count g.p must be an integer 1..16",
    "key": "a key the rules do not know",
    "number": "every number finite and at most 1e5 in size",
    "easing": "easing x 0..1, y -1..2, at most 64 different curves",
}


class _Dup(Exception):
    pass


def _pairs(items):
    d = {}
    for k, v in items:
        if k in d:
            raise _Dup(k)
        d[k] = v
    return d


def _no_const(name):
    raise ValueError(name)  # NaN / Infinity are not JSON


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def _num_in(v, lo, hi):
    return is_num(v) and lo <= v <= hi


def _empty_or_absent(v):
    return v is None or (isinstance(v, list) and not v)


def check_lottie(data: bytes, recolor=(), paused=None):
    """First broken rule token, or None. `paused` is a frame index or None (= freeze)."""
    if len(data) > MAX_BYTES:
        return "format"
    try:
        root = json.loads(data.decode("utf-8"), object_pairs_hook=_pairs, parse_constant=_no_const)
    except _Dup:
        return "duplicate-key"
    except RecursionError:
        return "depth"
    except ValueError:  # includes UnicodeDecodeError, JSONDecodeError, huge ints
        return "format"
    if not isinstance(root, dict):
        return "format"
    return _walk(root) or _structure(root, list(recolor), paused)


# ---- walk: depth, nodes, numbers, expressions, slots, key whitelists, easing ------------------

def _walk(root):
    nodes = 0
    easings = set()

    def visit(value, depth):
        nonlocal nodes
        nodes += 1
        if nodes > MAX_NODES:
            return "nodes"
        if depth > MAX_DEPTH:
            return "depth"
        if is_num(value):
            if value != value or abs(value) > MAX_MAGNITUDE:  # NaN, inf, too big
                return "number"
        elif isinstance(value, dict):
            for k, v in value.items():
                if k == "sid":
                    return "slots"
                if k == "x" and isinstance(v, str):
                    return "expression"
            if "k" in value and not all(k in PROPERTY_KEYS for k in value):
                return "key"
            if "t" in value and "ty" not in value and not all(k in KEYFRAME_KEYS for k in value):
                return "key"
            # every map of an animated `k` list is a keyframe whatever keys it has
            k = value.get("k")
            if isinstance(k, list):
                for frame in k:
                    if not isinstance(frame, dict):
                        continue
                    if not _easing_ok(frame.get("i"), frame.get("o"), easings):
                        return "easing"
                    if not all(key in KEYFRAME_KEYS for key in frame):
                        return "key"
            if (_is_handle(value.get("i")) or _is_handle(value.get("o"))) and \
                    not _easing_ok(value.get("i"), value.get("o"), easings):
                return "easing"
            for v in value.values():
                p = visit(v, depth + 1)
                if p:
                    return p
        elif isinstance(value, list):
            for item in value:
                p = visit(item, depth + 1)
                if p:
                    return p
        return None

    return visit(root, 1)


def _easing_ok(i, o, seen):
    def axis(v, lo, hi):
        return v is None or _num_in(v, lo, hi) or (isinstance(v, list) and all(_num_in(e, lo, hi) for e in v))

    def handle(h):
        return h is None or (isinstance(h, dict) and axis(h.get("x"), 0, 1) and axis(h.get("y"), -1, 2))

    if not handle(i) or not handle(o):
        return False
    if i is None and o is None:
        return True
    sep = (",", ":")
    seen.add(json.dumps(i, separators=sep) + "|" + json.dumps(o, separators=sep))
    return len(seen) <= MAX_EASINGS


def _is_handle(v):
    return isinstance(v, dict) and any(is_num(a) or isinstance(a, list) for a in (v.get("x"), v.get("y")))


# ---- structure ---------------------------------------------------------------------------------

def _structure(root, recolor, paused):
    if "slots" in root:
        return "slots"
    if not all(k in ROOT_KEYS for k in root):
        return "key"
    if not _num_in(root.get("fr"), 1, 60):
        return "frame-rate"
    ip, op = root.get("ip"), root.get("op")
    if not is_num(ip) or not is_num(op) or ip >= op or op - ip > MAX_FRAMES:
        return "duration"
    if not _num_in(root.get("w"), 1, MAX_SIDE) or not _num_in(root.get("h"), 1, MAX_SIDE):
        return "canvas"
    ddd = root.get("ddd")
    if ddd is not None and (isinstance(ddd, bool) or ddd != 0):
        return "3d"
    if not all(_empty_or_absent(root.get(k)) for k in ("assets", "fonts", "chars")):
        return "assets"
    layers = root.get("layers")
    if not isinstance(layers, list) or not layers or len(layers) > MAX_LAYERS:
        return "layers"
    parents, groups = {}, set()
    for layer in layers:
        if not isinstance(layer, dict):
            return "layers"
        p = _layer(layer, parents, groups)
        if p:
            return p
    for parent in parents.values():
        if parent is not None and parent not in parents:
            return "parent"
    if _has_cycle(parents):
        return "parent-cycle"
    if len(recolor) > MAX_RECOLOR:
        return "recolor"
    for name in recolor:
        if not name or len(name.encode("utf-16-le", "surrogatepass")) // 2 > MAX_NAME or name not in groups:
            return "recolor"
    if paused is not None and (paused < 0 or paused >= op - ip):
        return "paused"
    return None


def _layer(layer, parents, groups):
    ty = layer.get("ty")
    if isinstance(ty, bool) or ty not in (3, 4):
        return "layer-type"
    if "tt" in layer or "td" in layer:
        return "matte"
    if "ef" in layer:
        return "effects"
    if not all(k in LAYER_KEYS for k in layer):
        return "key"
    ks = layer.get("ks")
    if ks is not None and (not isinstance(ks, dict) or not all(k in TRANSFORM_KEYS for k in ks)):
        return "key"
    ind = layer.get("ind")
    if not is_int(ind) or ind in parents:
        return "layer-index"
    parent = layer.get("parent")
    if parent is not None and not is_int(parent):
        return "parent"
    parents[ind] = parent
    shapes = layer.get("shapes")
    if shapes is None:
        return None
    if not isinstance(shapes, list):
        return "shape"
    return _shapes(shapes, groups)


def _shapes(shapes, groups):
    for item in shapes:
        if not isinstance(item, dict):
            return "shape"
        ty = item.get("ty")
        if not isinstance(ty, str) or ty not in SHAPE_TYPES:
            return "shape"
        if ty in ("st", "gs") and "d" in item:
            return "dash"
        allowed = SHAPE_KEYS[ty]
        if not all(k in SHAPE_COMMON or k in allowed for k in item):
            return "key"
        if ty in ("gf", "gs") and not _gradient_ok(item.get("g")):
            return "gradient"
        if ty == "sr" and not _star_ok(item.get("pt")):
            return "star-points"
        if ty == "gr":
            if isinstance(item.get("nm"), str):
                groups.add(item["nm"])
            inner = item.get("it")
            if inner is not None:
                if not isinstance(inner, list):
                    return "shape"
                p = _shapes(inner, groups)
                if p:
                    return p
    return None


def _star_ok(pt):
    """pt is a static number or keyframes; every number (keyframe s and e too) is 0..64."""
    if not isinstance(pt, dict):
        return False

    def one(v):
        return _num_in(v, 0, MAX_STAR_POINTS)

    def value(v):
        return one(v) if is_num(v) else isinstance(v, list) and bool(v) and all(one(e) for e in v)

    k = pt.get("k")
    if is_num(k):
        return one(k)
    if not isinstance(k, list) or not k:
        return False
    for frame in k:
        if is_num(frame):
            if not one(frame):
                return False
        elif isinstance(frame, dict):
            for key in ("s", "e"):
                if key in frame and not value(frame[key]):
                    return False
        else:
            return False
    return True


def _gradient_ok(g):
    return isinstance(g, dict) and is_int(g.get("p")) and 1 <= g["p"] <= MAX_GRADIENT_STOPS


def _has_cycle(parents):
    done = set()
    for start in parents:
        path, at = set(), start
        while at is not None and at not in done:
            if at in path:
                return True
            path.add(at)
            at = parents.get(at)
        done |= path
    return False
