#!/usr/bin/env python3
"""Zip each plugin in src/<type>/<slug>/ into a flat build folder per slug, and write the catalogues."""
import json
import pathlib
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, DIST = ROOT / "src", ROOT / "dist"
# file -> (repository name shown in the app, which entries it holds)
CATALOGS = {
    "plugins.json": ("Hilody plugins", lambda e: True),
    "plugins-basic.json": ("Hilody lyrics & AI", lambda e: e["type"] != "streaming"),
    "plugins-streaming.json": ("Hilody music sources", lambda e: e["type"] == "streaming"),
}

def build_one(plugin_dir: pathlib.Path) -> dict:
    manifest = json.loads((plugin_dir / "plugin.json").read_text(encoding="utf-8"))
    meta = manifest["metadata"]
    slug = plugin_dir.name
    out = DIST / slug
    out.mkdir(parents=True, exist_ok=True)
    zip_path = out / "plugin.zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(plugin_dir.rglob("*")):
            if f.is_file() and f.name != "plugin.zip":  # never pack an old package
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
                # The build folder and the app's install id come from the slug alone.
                if any(p.name == plugin_dir.name for p in found):
                    raise SystemExit(f"{plugin_dir}: another plugin type already has the slug {plugin_dir.name!r}")
                found.append(plugin_dir)
    return sorted(found, key=lambda p: p.name)  # catalog order stays by slug


def main() -> None:
    data = [build_one(d) for d in plugin_dirs()]
    for file, (name, holds) in CATALOGS.items():
        catalog = {"metadata": {"name": name, "author": "hilody"}, "data": [e for e in data if holds(e)]}
        (ROOT / file).write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(data)} plugin(s) built")


if __name__ == "__main__":
    main()

