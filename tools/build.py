#!/usr/bin/env python3
"""Zip each plugin in src/<type>/<slug>/ into a flat build folder per slug, and write the catalogues
(plugins, and the chat skills in chat-skills/<id>/SKILL.md)."""
import hashlib
import json
import pathlib
import re
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, DIST = ROOT / "src", ROOT / "dist"
# file -> (repository name shown in the app, which entries it holds)
CATALOGS = {
    "plugins.json": ("Hilody plugins", lambda e: True),
    "plugins-basic.json": ("Hilody Plugins", lambda e: not plays_music(e)),
    "plugins-streaming.json": ("Hilody music sources", lambda e: plays_music(e)),
}

# folder -> the scripts and "usesAi" every plugin in it has.
FOLDERS = json.loads((ROOT / "tools" / "checks" / "catalog" / "folders.json").read_text(encoding="utf-8"))
# Script names from before roles: one of them in a package means it was not (wholly) moved.
OLD_NAMES = {"search", "stream", "lyrics", "song", "autocomplete", "resolve", "translate", "romanize",
             "chat", "home", "genre", "album", "playlist", "artist", "related"}


def plays_music(entry: dict) -> bool:
    return any(name.startswith("music.") for name in entry["scripts"])


def old_form(folder: str, manifest: dict) -> bool:
    meta, scripts = manifest["metadata"], manifest["script"]
    rule = FOLDERS[folder]
    return (
        "type" in meta
        or "hosts" in meta
        or bool(OLD_NAMES & set(scripts))
        or not set(rule["scripts"]) <= set(scripts)
        or (meta.get("usesAi") is True) != rule["usesAi"]
    )

# Built and checked like the others, but not offered in the catalogues: the terms of
# these services limit it (CATALOGUE-TRIAL.md).
HIDDEN = {"deezer", "genie", "melon"}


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
        "scripts": list(manifest["script"]),
        "path": f"dist/{slug}/plugin.zip",
    }
    for key in ("usesAi", "features", "author", "description", "languages"):
        if key in meta:
            entry[key] = meta[key]
    if (plugin_dir / "icon.png").exists():
        (out / "icon.png").write_bytes((plugin_dir / "icon.png").read_bytes())
        entry["icon"] = f"dist/{slug}/icon.png"
    return entry


def plugin_dirs() -> list[pathlib.Path]:
    """Plugins sit in src/<folder>/<slug>/. Stops before anything is written when one
    of them is not in the current form: a catalogue never mixes the two."""
    found, old = [], []
    for folder in sorted(SRC.iterdir()) if SRC.exists() else []:
        if not folder.is_dir():
            continue
        for plugin_dir in sorted(folder.iterdir()):
            if (plugin_dir / "plugin.json").exists():
                if folder.name not in FOLDERS:
                    raise SystemExit(f"{folder}: not a plugin folder")
                manifest = json.loads((plugin_dir / "plugin.json").read_text(encoding="utf-8"))
                if old_form(folder.name, manifest):
                    old.append(f"{folder.name}/{plugin_dir.name}")
                # The build folder and the app's install id come from the slug alone.
                if any(p.name == plugin_dir.name for p in found):
                    raise SystemExit(f"{plugin_dir}: another plugin type already has the slug {plugin_dir.name!r}")
                found.append(plugin_dir)
    if old:
        raise SystemExit(f"{len(old)} plugin(s) not in the current form (node tools/check.js plugin <slug>): {', '.join(old)}")
    return sorted(found, key=lambda p: p.name)  # catalog order stays by slug


SKILLS = ROOT / "chat-skills"
# The one shape the app's own skill export writes: `key: "JSON string"`, `metadata` indented by two.
SKILL_LINE = re.compile(r'(  )?([a-z-]+): (".*")')
SKILL_TOP_KEYS = ("name", "description", "allowed-tools")
SKILL_METADATA_KEYS = ("hilody-display-name", "hilody-tools", "author", "version")


def read_frontmatter(path: pathlib.Path) -> dict:
    """Top keys and `metadata` keys in one dict; any other line stops the build."""
    lines = path.read_text(encoding="utf-8").split("\n")
    if lines[0] != "---" or "---" not in lines[1:]:
        raise SystemExit(f"{path}:1: no frontmatter between two --- lines")
    found, in_metadata = {}, False
    for number, line in enumerate(lines[1 : lines.index("---", 1)], start=2):
        if line == "metadata:" and not in_metadata:
            in_metadata = True
            continue
        match = SKILL_LINE.fullmatch(line)
        keys = SKILL_METADATA_KEYS if match and match[1] else SKILL_TOP_KEYS
        if not match or match[2] not in keys or match[2] in found or (match[1] and not in_metadata):
            raise SystemExit(f"{path}:{number}: not a line of a skill file: {line!r}")
        try:
            found[match[2]] = json.loads(match[3])
        except ValueError:
            raise SystemExit(f"{path}:{number}: not a JSON string: {match[3]}") from None
        in_metadata = in_metadata and bool(match[1])
    return found


def skill_entry(path: pathlib.Path) -> dict:
    meta = read_frontmatter(path)
    skill_id = path.parent.name
    for key in ("name", "description", "hilody-display-name", "author", "version"):
        if key not in meta:
            raise SystemExit(f"{path}: {key} is missing")
    if meta["name"] != skill_id:
        raise SystemExit(f"{path}: name {meta['name']!r} is not its folder {skill_id!r}")
    # A store skill always says which tools it uses: a missing list would mean every tool.
    if ("allowed-tools" in meta) == ("hilody-tools" in meta) or meta.get("hilody-tools", "none") != "none":
        raise SystemExit(f'{path}: needs either allowed-tools or hilody-tools: "none"')
    if not re.fullmatch(r"[1-9][0-9]*", meta["version"]):
        raise SystemExit(f"{path}: version {meta['version']!r} is not a whole number from 1")
    data = path.read_bytes()
    return {
        "id": skill_id,
        "schema": 1,
        "version": int(meta["version"]),
        "name": meta["hilody-display-name"],
        "author": meta["author"],
        "description": meta["description"],
        "tools": meta.get("allowed-tools", "").split(),
        "path": path.relative_to(ROOT).as_posix(),
        "size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
    }


def build_skills() -> None:
    out = ROOT / "skills.json"
    old = json.loads(out.read_text(encoding="utf-8"))["skills"] if out.exists() else []
    published = {e["id"]: e for e in old}
    skills = [skill_entry(p) for p in sorted(SKILLS.glob("*/SKILL.md"), key=lambda p: p.parent.name)]
    for entry in skills:
        was = published.get(entry["id"])
        # An installed copy is only offered an update when the version grows.
        if was and entry["sha256"] != was["sha256"] and entry["version"] <= was["version"]:
            raise SystemExit(f"{entry['path']}: the file changed, raise its version above {was['version']}")
    # `data` stays: released apps refuse a catalogue without it.
    catalog = {"metadata": {"name": "Hilody skill", "author": "hilody"}, "data": [], "skills": skills}
    out.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(skills)} skill(s) listed")


def main() -> None:
    data = [build_one(d) for d in plugin_dirs()]
    for file, (name, holds) in CATALOGS.items():
        catalog = {"metadata": {"name": name, "author": "hilody"}, "data": [e for e in data if holds(e) and e["slug"] not in HIDDEN]}
        (ROOT / file).write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(data)} plugin(s) built, {len(HIDDEN)} of them not listed")
    build_skills()


if __name__ == "__main__":
    main()

