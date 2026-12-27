#!/usr/bin/env python3
"""Validate all skins, build dist/<id>/skin.zip + previews, write skins.json,
and update the skin gallery tables in README.md and README.vi.md.

Usage:
  python3 -I tools/build.py
"""
import hashlib
import html
import importlib.util
import io
import json
import pathlib
import re
import shutil
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
CATALOG_META = {"name": "Hilody skin", "author": "hilody"}
FIXED_ZIP_TIME = (2026, 1, 1, 0, 0, 0)
MAX_CATALOG_SKINS = 500
MAX_CATALOG_BYTES = 1024 * 1024

GALLERY_START = "<!-- skins-gallery:start -->"
GALLERY_END = "<!-- skins-gallery:end -->"
GALLERY_IMG_WIDTH = 240
README_TARGETS = (
    ("README.md", "en"),
    ("README.vi.md", "vi"),
)

# Short English descriptions for skins whose skin.json manifest uses Vietnamese.
# Any skin not listed here falls back to its manifest description.
EN_DESCRIPTIONS: dict[str, str] = {
    "aurora": "Mirrored wave with teal-to-purple glow",
    "anime": "A game dialogue box under a rooftop sky, the singer standing behind it",
    "aurora-strands": "Four glowing teal-to-purple strands pulsing with the music",
    "autumn": "Warm autumn colors with drifting maple leaves",
    "bakery": "A code editor in warm cream: a candy around the sung line, a strawberry caret",
    "bouncing-ball": "A dot bounces from word to word as they are sung, in the colours of the app",
    "brushstroke": "A brush paints jade mountains and a vermilion sun over a sketch",
    "board": "Departure-board lettering on an orange rail line",
    "bubble": "Jade dots with rising bubbles",
    "car": "Classic car cruising along a thin track",
    "cassette": "Retro cassette tape with spinning reels",
    "cat": "Walking cat that curls up to sleep when paused",
    "code": "Each line is typed as a line of code, numbered, in the colours of the app",
    "coffee": "Steaming coffee cup gliding across the bar",
    "firefly": "Glowing dots with floating fireflies",
    "firefly-strands": "Two warm golden strands converging with rising fireflies",
    "fish": "Swimming fish riding a gentle wave",
    "flame": "Height-colored fire bars with rising sparks",
    "garden": "Flowers open beside the lyrics as they are sung; the seek bar is a flower bed and a watering can",
    "ghost": "Cute floating ghost on a wavy track",
    "glass": "Stained glass windows lit by a passing candle",
    "hanoi": "Ink sketch of a Hanoi street, coloured in by a flower bicycle",
    "heartbeat": "Rhythmic wave with floating hearts",
    "lantern": "Old-town lanterns light up beside the lyrics as they are sung; the seek bar is a lamp string and a boat",
    "letter": "Two people writing letters: blue and red ink, serif type",
    "lotus": "Lotus buds open behind a swimming koi",
    "matrix": "Cyberpunk neon-green bars with character rain that follows the music",
    "neon-night": "Lyrics typed as code on a violet night, with glow and pixel pictures",
    "nebula-strands": "Four per-strand colored waves converging through a glowing star",
    "neon": "Pure declarative pink-to-blue glowing bars",
    "pixel": "An eight-bit dialogue box over a town at night",
    "puppet": "A shadow-puppet stage with a lacquered dialogue box",
    "notes": "Music-reactive wave emitting musical notes",
    "ocean": "Deep-blue ocean wave with sea spray particles",
    "rainbow": "Multicolor mirrored wave with neon glow",
    "rocket": "Spaceship flying across the wave with thruster flames",
    "scroll": "A traveller's parchment with torn edges over a hand-drawn map",
    "runner": "Stick figure running along a thin track",
    "sakura": "Soft pink wave with falling cherry blossom petals",
    "sakura-strands": "Three soft-pink silk strands converging with falling petals",
    "ruled-paper": "Lyrics in blue ink on ruled paper, the sung line marked with a highlighter",
    "snail": "Crawling snail with a fixed-color trail",
    "snowball": "A snowball that grows as it rolls through the song",
    "snowplow": "Snow plough clearing the road past pines and a cabin",
    "starfall": "Golden wave with sparkling falling stars",
    "sunset": "Red-to-gold sunset hills with warm glow",
    "terminal": "Lyrics typed into a green-on-black terminal with a block caret",
    "web-page": "Each lyrics line is a markup tag, with indent guides",
    "vinyl": "Spinning Lottie vinyl record tinted to your theme",
}

_IMG_SRC_RE = re.compile(r'<img\b[^>]*\bsrc="([^"]+)"')
_LINK_HREF_RE = re.compile(r'\]\(([^)\s]+)\)')

_spec = importlib.util.spec_from_file_location(
    "check",
    pathlib.Path(__file__).resolve().parent / "check.py",
)
check = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check)


def zip_skin(skin_dir: pathlib.Path) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(skin_dir.rglob("*")):
            if f.is_file():
                info = zipfile.ZipInfo(f.relative_to(skin_dir).as_posix(), FIXED_ZIP_TIME)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                z.writestr(info, f.read_bytes())
    return buf.getvalue()


def preview_outputs(skin_id: str, manifest: dict, parts: list[str]) -> dict[str, dict[str, str]]:
    """Compute the extracted dist/<id>/ preview paths for a validated manifest."""
    preview_out: dict[str, dict[str, str]] = {}
    for part in parts:
        preview_out[part] = {}
        raw_pv = manifest["preview"][part]
        if isinstance(raw_pv, str):
            ext = pathlib.Path(raw_pv).suffix.lower()
            rel_out = f"dist/{skin_id}/{part}{ext}"
            preview_out[part]["light"] = rel_out
            preview_out[part]["dark"] = rel_out
        else:
            for mode in ("light", "dark"):
                rel_src = raw_pv[mode]
                ext = pathlib.Path(rel_src).suffix.lower()
                preview_out[part][mode] = f"dist/{skin_id}/{part}-{mode}{ext}"
    return preview_out


def build_one(skin_dir: pathlib.Path, manifest: dict, parts: list[str], dist_dir: pathlib.Path) -> dict:
    skin_id = manifest["id"]
    out_dir = dist_dir / skin_id
    out_dir.mkdir(parents=True, exist_ok=True)

    zip_bytes = zip_skin(skin_dir)
    zip_path = out_dir / "skin.zip"
    zip_path.write_bytes(zip_bytes)

    expected_files = {"skin.zip"}
    preview_out = preview_outputs(skin_id, manifest, parts)
    for part in parts:
        raw_pv = manifest["preview"][part]
        if isinstance(raw_pv, str):
            out_name = pathlib.Path(preview_out[part]["light"]).name
            (out_dir / out_name).write_bytes((skin_dir / raw_pv).read_bytes())
            expected_files.add(out_name)
        else:
            for mode in ("light", "dark"):
                rel_src = raw_pv[mode]
                out_name = pathlib.Path(preview_out[part][mode]).name
                (out_dir / out_name).write_bytes((skin_dir / rel_src).read_bytes())
                expected_files.add(out_name)

    for existing in sorted(out_dir.iterdir()):
        if existing.name not in expected_files:
            if existing.is_dir():
                shutil.rmtree(existing)
            else:
                existing.unlink()

    entry: dict = {
        "id": skin_id,
        "name": manifest["name"],
        "version": manifest["version"],
        "schema": manifest["schema"],
        "author": manifest["author"],
    }
    if "description" in manifest:
        entry["description"] = manifest["description"]
    entry["license"] = manifest["license"]
    entry["parts"] = parts
    entry["path"] = f"dist/{skin_id}/skin.zip"
    entry["size"] = len(zip_bytes)
    entry["sha256"] = hashlib.sha256(zip_bytes).hexdigest()
    entry["preview"] = preview_out
    return entry


def _md_cell(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("|", "&#124;")
        .replace("\r", " ")
        .replace("\n", " ")
    )


def _img_tag(src: str, alt: str) -> str:
    safe_src = html.escape(src, quote=True)
    safe_alt = html.escape(alt, quote=True).replace("|", "&#124;")
    return f'<img src="{safe_src}" alt="{safe_alt}" width="{GALLERY_IMG_WIDTH}">'


def _skin_description(skin: dict, lang: str) -> str:
    if lang == "en":
        return skin.get("description_en") or EN_DESCRIPTIONS.get(skin["id"]) or skin.get("description", "")
    if lang == "vi":
        return skin.get("description_vi") or skin.get("description") or EN_DESCRIPTIONS.get(skin["id"], "")
    raise ValueError(f"Unsupported README language: {lang!r}")


def _gallery_sections(skins: list[dict]) -> list[tuple[str, list[dict]]]:
    """(part, skins that have it), in check.KNOWN_PARTS order; empty parts are left out."""
    sections = [(part, [s for s in skins if part in s["parts"]]) for part in check.KNOWN_PARTS]
    return [(part, rows) for part, rows in sections if rows]


def render_gallery(skins: list[dict], lang: str) -> str:
    """Render the Markdown gallery for README.md (en) or README.vi.md (vi).

    One table per part, each row with that part's preview; a single part has no heading.
    """
    count = len(skins)
    if lang == "en":
        summary = f"{count} skin available." if count == 1 else f"{count} skins available."
        header = "| Light | Dark | Skin | Description | Version | Download |"
        light_label, dark_label = "light", "dark"
        titles = {"seekbar": "Seek bar", "lyrics": "Lyrics"}
    elif lang == "vi":
        summary = f"Hiện có {count} skin."
        header = "| Sáng | Tối | Skin | Mô tả | Phiên bản | Tải gói |"
        light_label, dark_label = "sáng", "tối"
        titles = {"seekbar": "Thanh tua", "lyrics": "Lời bài hát"}
    else:
        raise ValueError(f"Unsupported README language: {lang!r}")

    lines = [summary]
    sections = _gallery_sections(skins)
    for part, rows in sections:
        lines.append("")
        if len(sections) > 1:
            lines += [f"### {titles[part]}", ""]
        lines += [header, "| :---: | :---: | :--- | :--- | :---: | :---: |"]
        for skin in rows:
            skin_id = skin["id"]
            name = skin["name"]
            desc = _md_cell(_skin_description(skin, lang))
            pv = skin["preview"][part]
            light_cell = _img_tag(pv["light"], f"{name} ({light_label})")
            dark_cell = _img_tag(pv["dark"], f"{name} ({dark_label})")
            skin_cell = f"**{_md_cell(name)}**<br>`{skin_id}`"
            zip_cell = f"[skin.zip]({skin['path']})"
            lines.append(
                f"| {light_cell} | {dark_cell} | {skin_cell} | {desc} | {skin['version']} | {zip_cell} |"
            )
    return "\n".join(lines)


def _find_gallery_span(content: str, label: str) -> tuple[int, int]:
    start_count = content.count(GALLERY_START)
    end_count = content.count(GALLERY_END)
    if start_count != 1 or end_count != 1:
        raise ValueError(
            f"{label}: expected exactly one {GALLERY_START!r} and {GALLERY_END!r} marker "
            f"(found {start_count} start, {end_count} end)"
        )
    start_idx = content.index(GALLERY_START) + len(GALLERY_START)
    end_idx = content.index(GALLERY_END)
    if start_idx > end_idx:
        raise ValueError(f"{label}: {GALLERY_START!r} appears after {GALLERY_END!r}")
    return start_idx, end_idx


def extract_gallery_block(content: str, label: str = "README") -> str:
    start_idx, end_idx = _find_gallery_span(content, label)
    return content[start_idx:end_idx].strip("\r\n")


def replace_gallery_block(content: str, gallery: str, label: str = "README") -> str:
    start_idx, end_idx = _find_gallery_span(content, label)
    return f"{content[:start_idx]}\n{gallery}\n{content[end_idx:]}"


def update_readmes(root: pathlib.Path, skins: list[dict]) -> list[str]:
    updated: list[str] = []
    for filename, lang in README_TARGETS:
        readme_path = root / filename
        if not readme_path.is_file():
            continue
        content = readme_path.read_text(encoding="utf-8")
        new_content = replace_gallery_block(content, render_gallery(skins, lang), label=filename)
        readme_path.write_text(new_content, encoding="utf-8", newline="\n")
        updated.append(filename)
    return updated


def gallery_entries_from_src(src_dir: pathlib.Path) -> list[dict]:
    """Build expected gallery-relevant catalog entries directly from src/*/<id>/."""
    validated = check.check_all(src_dir, quiet=True)
    entries: list[dict] = []
    for _, manifest, parts in validated:
        skin_id = manifest["id"]
        entry: dict = {
            "id": skin_id,
            "name": manifest["name"],
            "version": manifest["version"],
            "parts": parts,
            "path": f"dist/{skin_id}/skin.zip",
            "preview": preview_outputs(skin_id, manifest, parts),
        }
        if "description" in manifest:
            entry["description"] = manifest["description"]
        entries.append(entry)
    entries.sort(key=lambda s: s["id"])
    return entries


def _check_relative_asset(root: pathlib.Path, rel: str, label: str) -> None:
    if not rel or rel.startswith("/") or "://" in rel or ".." in pathlib.PurePosixPath(rel).parts:
        raise ValueError(f"{label}: expected repo-relative path, got {rel!r}")
    target = root / rel
    if not target.is_file():
        raise ValueError(f"{label}: referenced file does not exist: {rel}")


def check_readmes_in_sync(root: pathlib.Path = ROOT) -> None:
    """Verify skins.json and both README galleries match src/ and every linked file exists."""
    expected_entries = gallery_entries_from_src(root / "src")

    catalog_path = root / "skins.json"
    if not catalog_path.is_file():
        raise ValueError("skins.json is missing; run python3 -I tools/build.py")
    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    catalog_skins = catalog.get("skins")
    if not isinstance(catalog_skins, list):
        raise ValueError("skins.json: missing 'skins' list")

    catalog_projected = [
        {
            k: s[k]
            for k in ("id", "name", "version", "description", "parts", "path", "preview")
            if k in s
        }
        for s in catalog_skins
    ]
    if catalog_projected != expected_entries:
        raise ValueError("skins.json is out of sync with src/; run python3 -I tools/build.py")

    for filename, lang in README_TARGETS:
        readme_path = root / filename
        if not readme_path.is_file():
            raise ValueError(f"{filename} is missing")
        content = readme_path.read_text(encoding="utf-8")
        actual = extract_gallery_block(content, label=filename)
        expected = render_gallery(expected_entries, lang)
        if actual != expected:
            raise ValueError(f"{filename} gallery is out of sync with build output; run python3 -I tools/build.py")

        img_paths = _IMG_SRC_RE.findall(actual)
        row_count = sum(len(rows) for _, rows in _gallery_sections(expected_entries))
        expected_img_count = 2 * row_count
        if len(img_paths) != expected_img_count:
            raise ValueError(
                f"{filename}: expected {expected_img_count} gallery image(s), found {len(img_paths)}"
            )
        for rel in img_paths:
            _check_relative_asset(root, rel, f"{filename} gallery image")

        link_paths = _LINK_HREF_RE.findall(actual)
        if len(link_paths) != row_count:
            raise ValueError(
                f"{filename}: expected {row_count} gallery package link(s), found {len(link_paths)}"
            )
        for rel in link_paths:
            _check_relative_asset(root, rel, f"{filename} gallery package link")


def build_all(root: pathlib.Path = ROOT, quiet: bool = False) -> dict:
    src_dir = root / "src"
    dist_dir = root / "dist"
    validated = check.check_all(src_dir, quiet=quiet)
    if len(validated) > MAX_CATALOG_SKINS:
        raise SystemExit(f"Catalog has {len(validated)} skins (max {MAX_CATALOG_SKINS})")

    dist_dir.mkdir(parents=True, exist_ok=True)
    valid_ids = {m["id"] for _, m, _ in validated}
    for existing in sorted(dist_dir.iterdir()):
        if existing.name not in valid_ids:
            if existing.is_dir():
                shutil.rmtree(existing)
            else:
                existing.unlink()

    skins = [build_one(skin_dir, manifest, parts, dist_dir) for skin_dir, manifest, parts in validated]
    skins.sort(key=lambda s: s["id"])

    catalog = {
        "metadata": CATALOG_META,
        "data": [],
        "skins": skins,
    }
    catalog_bytes = (json.dumps(catalog, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if len(catalog_bytes) > MAX_CATALOG_BYTES:
        raise SystemExit(f"skins.json is {len(catalog_bytes)} bytes (max {MAX_CATALOG_BYTES})")
    (root / "skins.json").write_bytes(catalog_bytes)

    try:
        updated_readmes = update_readmes(root, skins)
    except ValueError as e:
        raise SystemExit(str(e))

    if not quiet:
        extra = f", {', '.join(updated_readmes)}" if updated_readmes else ""
        print(f"{len(skins)} skin(s) built -> skins.json ({len(catalog_bytes)} bytes){extra}")
    return catalog


def main() -> None:
    build_all(ROOT)


if __name__ == "__main__":
    main()
