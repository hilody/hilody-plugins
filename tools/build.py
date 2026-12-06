#!/usr/bin/env python3
"""Zip each plugin in src/<type>/<slug>/ into a flat build folder per slug, and write plugins.json."""
import json
import pathlib
import sys
import zipfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import check_seekbar  # the one set of seekbar rules (also run alone: tools/check_seekbar.py)

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, DIST = ROOT / "src", ROOT / "dist"
CATALOG_META = {"name": "Hilody plugins", "author": "hilody"}

def build_one(plugin_dir: pathlib.Path) -> dict:
    manifest = json.loads((plugin_dir / "plugin.json").read_text(encoding="utf-8"))
    meta = manifest["metadata"]
    slug = plugin_dir.name
    if meta.get("type") == "seekbar":
        check_seekbar.check_plugin(plugin_dir)
    out = DIST / slug
    out.mkdir(parents=True, exist_ok=True)
    zip_path = out / "plugin.zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(plugin_dir.rglob("*")):
            if f.is_file():
                # Fixed timestamp so an unchanged plugin gives the same zip.
                info = zipfile.ZipInfo(f.relative_to(plugin_dir).as_posix(), (2026, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                z.writestr(info, f.read_bytes())
    entry = {
        "slug": slug,
        "name": meta["name"],
        "version": meta["version"],
        "apiVersion": meta.get("apiVersion", 1),
        "type": meta["type"],
        "hosts": meta.get("hosts", []),
        "path": f"dist/{slug}/plugin.zip",
    }
    for key in ("author", "description", "languages"):
        if key in meta:
            entry[key] = meta[key]
    if meta.get("type") == "seekbar" and "lottie" in (manifest["seekbar"].get("thumb") or {}):
        # An app that does not know Lottie counts the entry as "needs a newer Hilody".
        entry["features"] = ["seekbar.lottie"]
    if (plugin_dir / "icon.png").exists():
        (out / "icon.png").write_bytes((plugin_dir / "icon.png").read_bytes())
        entry["icon"] = f"dist/{slug}/icon.png"
    return entry


def plugin_dirs() -> list[pathlib.Path]:
    """Plugins sit in src/<type>/<slug>/; the type folder must match metadata.type."""
    found = []
    for type_dir in sorted(SRC.iterdir()) if SRC.exists() else []:
        if not type_dir.is_dir():
            continue
        for plugin_dir in sorted(type_dir.iterdir()):
            if (plugin_dir / "plugin.json").exists():
                meta = json.loads((plugin_dir / "plugin.json").read_text(encoding="utf-8"))["metadata"]
                if meta["type"] != type_dir.name:
                    raise SystemExit(f"{plugin_dir}: type {meta['type']!r} is not its folder {type_dir.name!r}")
                found.append(plugin_dir)
    return sorted(found, key=lambda p: p.name)  # catalog order stays by slug


def main() -> None:
    data = [build_one(d) for d in plugin_dirs()]
    catalog = {"metadata": CATALOG_META, "data": data}
    (ROOT / "plugins.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(data)} plugin(s) built")


if __name__ == "__main__":
    main()

