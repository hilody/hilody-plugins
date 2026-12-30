#!/usr/bin/env python3
"""Convert seekbar plugins from a hilody-plugins checkout into hilody-skins format.

Idempotent and re-runnable: writes src/seekbar/<id>/skin.json and syncs assets/
without touching any existing preview/ files unless --previews is passed.

Usage:
  python3 tools/import_from_plugins.py <hilody-plugins-checkout>
  python3 tools/import_from_plugins.py <hilody-plugins-checkout> --previews <dir>
"""
import argparse
import json
import pathlib
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DEST_SEEKBAR = ROOT / "src" / "seekbar"


def resolve_source_dir(arg: pathlib.Path) -> pathlib.Path:
    candidate = arg / "src" / "seekbar"
    if candidate.is_dir():
        return candidate
    if arg.is_dir() and any((d / "plugin.json").is_file() for d in arg.iterdir() if d.is_dir()):
        return arg
    raise SystemExit(f"No seekbar plugins found in {arg}")


def build_skin_manifest(slug: str, plugin: dict) -> dict:
    meta = plugin.get("metadata")
    if not isinstance(meta, dict) or meta.get("type") != "seekbar":
        raise SystemExit(f"{slug}: plugin.json is not a seekbar plugin")
    if meta.get("slug") and meta["slug"] != slug:
        raise SystemExit(f"{slug}: metadata.slug {meta['slug']!r} does not match folder name")
    if "seekbar" not in plugin or not isinstance(plugin["seekbar"], dict):
        raise SystemExit(f"{slug}: missing seekbar block")

    skin: dict = {
        "schema": 1,
        "id": slug,
        "version": meta["version"],
        "name": meta["name"],
        "author": meta["author"],
        "license": meta["license"],
    }
    if "description" in meta:
        skin["description"] = meta["description"]
    skin["preview"] = {
        "seekbar": {
            "light": "preview/seekbar-light.webp",
            "dark": "preview/seekbar-dark.webp",
        }
    }
    skin["seekbar"] = plugin["seekbar"]
    return skin


def sync_assets(src_dir: pathlib.Path, dst_dir: pathlib.Path) -> None:
    src_assets = src_dir / "assets"
    dst_assets = dst_dir / "assets"
    if not src_assets.is_dir():
        if dst_assets.exists():
            shutil.rmtree(dst_assets)
        return

    dst_assets.mkdir(parents=True, exist_ok=True)
    expected = set()
    for f in sorted(src_assets.rglob("*")):
        if not f.is_file():
            continue
        rel = f.relative_to(src_assets)
        expected.add(rel)
        target = dst_assets / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        data = f.read_bytes()
        if not target.is_file() or target.read_bytes() != data:
            target.write_bytes(data)

    for f in sorted(dst_assets.rglob("*")):
        if f.is_file() and f.relative_to(dst_assets) not in expected:
            f.unlink()


def copy_previews(slug: str, preview_src: pathlib.Path, dst_dir: pathlib.Path) -> tuple[bool, bool]:
    copied = []
    for mode in ("light", "dark"):
        src_file = preview_src / f"{slug}-{mode}.webp"
        if src_file.is_file():
            out = dst_dir / "preview" / f"seekbar-{mode}.webp"
            out.parent.mkdir(parents=True, exist_ok=True)
            data = src_file.read_bytes()
            if not out.is_file() or out.read_bytes() != data:
                out.write_bytes(data)
            copied.append(True)
        else:
            copied.append(False)
    return copied[0], copied[1]


def import_all(src_root: pathlib.Path, preview_src: pathlib.Path | None = None) -> list[str]:
    DEST_SEEKBAR.mkdir(parents=True, exist_ok=True)
    plugin_dirs = [
        d for d in sorted(src_root.iterdir())
        if d.is_dir() and (d / "plugin.json").is_file()
    ]
    if not plugin_dirs:
        raise SystemExit(f"No seekbar plugins found in {src_root}")

    imported: list[str] = []
    for plugin_dir in plugin_dirs:
        slug = plugin_dir.name
        plugin = json.loads((plugin_dir / "plugin.json").read_text(encoding="utf-8"))
        skin = build_skin_manifest(slug, plugin)

        dst_dir = DEST_SEEKBAR / slug
        dst_dir.mkdir(parents=True, exist_ok=True)

        manifest_text = json.dumps(skin, ensure_ascii=False, indent=2) + "\n"
        manifest_path = dst_dir / "skin.json"
        if not manifest_path.is_file() or manifest_path.read_text(encoding="utf-8") != manifest_text:
            manifest_path.write_text(manifest_text, encoding="utf-8")

        sync_assets(plugin_dir, dst_dir)

        if preview_src is not None:
            copy_previews(slug, preview_src, dst_dir)

        imported.append(slug)
    return imported


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description="Convert seekbar plugins from a hilody-plugins checkout into src/seekbar/<id>/."
    )
    parser.add_argument(
        "plugins_checkout",
        type=pathlib.Path,
        help="Path to hilody-plugins checkout (or its src/seekbar directory).",
    )
    parser.add_argument(
        "--previews",
        type=pathlib.Path,
        default=None,
        help="Optional directory containing <id>-light.webp and <id>-dark.webp previews.",
    )
    args = parser.parse_args(argv)

    src_root = resolve_source_dir(args.plugins_checkout.resolve())
    preview_src = args.previews.resolve() if args.previews else None
    imported = import_all(src_root, preview_src)
    print(f"Imported {len(imported)} seekbar skin(s) into {DEST_SEEKBAR.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
