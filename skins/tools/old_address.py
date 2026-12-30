#!/usr/bin/env python3
"""Write the skin list for the old address, hilody/hilody-skins.

Apps that added that repository keep reading it, and an installed skin only gets
updates from the repository it came from. The list written there names the packages
here by their full address. Run it after every skin release:

  python3 -I skins/tools/old_address.py <hilody-skins checkout>
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "https://raw.githubusercontent.com/hilody/hilody-plugins/main/skins/"


def absolute(value, base):
    """[value] with every relative package or picture path below [base]."""
    if isinstance(value, dict):
        return {k: absolute(v, base) for k, v in value.items()}
    if isinstance(value, str) and value.startswith("dist/"):
        return base + value
    return value


def main() -> None:
    if len(sys.argv) not in (2, 3):
        raise SystemExit(__doc__)
    target = pathlib.Path(sys.argv[1]) / "skins.json"
    if not target.is_file():
        raise SystemExit(f"{target} is not there: not a hilody-skins checkout")
    # The second argument is another base, to try a branch before it is merged.
    base = sys.argv[2] if len(sys.argv) == 3 else BASE
    catalog = json.loads((ROOT / "skins.json").read_text(encoding="utf-8"))
    catalog["skins"] = [absolute(s, base) for s in catalog["skins"]]
    assert all(s["path"].startswith("https://") for s in catalog["skins"])
    target.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(catalog['skins'])} skin(s) listed at the old address")


if __name__ == "__main__":
    main()
