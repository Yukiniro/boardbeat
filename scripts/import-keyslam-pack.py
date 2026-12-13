#!/usr/bin/env python3
"""Convert a Keyslam sound pack (https://github.com/gumruyanzh/keyslam-packs) into
this app's pack format and copy only the samples it uses.

Keyslam stores press takes per strength tier. This app picks a random take per
press, so the soft, medium and hard tiers are pooled to give natural strength
variation. "slam" takes are left out: at typing speed they sound like accidents.

Usage: scripts/import-keyslam-pack.py <keyslam-pack-dir> <output-dir>
"""

import json
import shutil
import sys
from pathlib import Path

TIERS = ("soft", "medium", "hard")
GROUPS = {"alpha": "default", "space": "space", "enter": "enter", "backspace": "backspace", "modifier": "modifier"}


def main(src: Path, dst: Path) -> None:
    keyslam = json.loads((src / "pack.json").read_text())
    groups = {}
    for theirs, ours in GROUPS.items():
        group = keyslam["groups"].get(theirs)
        if not group:
            continue
        down = [name for tier in TIERS for name in group["down"].get(tier, [])]
        if down:
            groups[ours] = {"down": down, "up": group.get("up", [])}

    pack = {
        "formatVersion": 1,
        "id": keyslam["id"],
        "name": keyslam["name"],
        "author": keyslam["author"],
        "license": keyslam["license"],
        "source": "https://github.com/gumruyanzh/keyslam-packs/tree/main/examples/" + src.name,
        "groups": groups,
    }

    dst.mkdir(parents=True, exist_ok=True)
    used = sorted({name for g in groups.values() for name in g["down"] + g["up"]})
    for name in used:
        shutil.copy2(src / name, dst / name)
    (dst / "pack.json").write_text(json.dumps(pack, indent=2, ensure_ascii=False) + "\n")
    print(f"{pack['name']}: {len(groups)} groups, {len(used)} samples -> {dst}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
