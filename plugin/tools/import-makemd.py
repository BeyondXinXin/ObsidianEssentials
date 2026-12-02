"""Read a vault's make.md metadata and optionally export order and local settings."""
import argparse
import json
import os
from pathlib import Path, PurePosixPath
import re
import sqlite3
from contextlib import closing


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def convert(vault):
    config = read_json(vault / ".obsidian/plugins/make-md/data.json")
    orders, colors, expanded = {}, {}, []
    requested = set(config.get("expandedSpaces", []))
    subfolder = config.get("spaceSubFolder", ".space")
    databases = stale = 0
    for directory, dirs, _ in os.walk(vault):
        here = Path(directory)
        dirs[:] = [d for d in dirs if not d.startswith(".") and d != subfolder]
        rel = here.relative_to(vault)
        key = "/" if here == vault else rel.as_posix()
        branches = [PurePosixPath(*rel.parts[:i]).as_posix() for i in range(1, len(rel.parts) + 1)]
        if branches and "//" + "/".join(branches) in requested:
            expanded.append(key)
        space = here / subfolder
        definition = space / "def.json"
        if definition.is_file():
            label = read_json(definition).get("label", {}).get("color", "")
            match = re.fullmatch(r"var\(--mk-color-([a-z0-9-]+)\)", label or "")
            if match:
                color = match[1]
                variable = {"charcoal": "text-muted", "base-50": "color-base-50"}.get(color, "color-" + color)
                colors[key] = f"var(--{variable})"
        db = space / "context.mdb"
        if not db.is_file():
            continue
        databases += 1
        with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True)) as connection:
            names = {}
            for (path,) in connection.execute('SELECT "File" FROM files ORDER BY rowid'):
                if not isinstance(path, str):
                    continue
                child = PurePosixPath(path)
                if child.parent != PurePosixPath(rel.as_posix()) or not (here / child.name).exists():
                    stale += 1
                    continue
                names[child.name] = None
            if names:
                orders[key] = list(names)
    settings = dict(expanded=expanded, colors=colors, width=700)
    print(f"{databases} databases, {len(orders)} ordered folders, {sum(map(len, orders.values()))} entries, {stale} stale or indirect rows skipped.")
    return orders, settings


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vault", type=Path)
    parser.add_argument("--output", type=Path, help="New mynote-order.json file (default: dry run)")
    parser.add_argument("--settings-output", type=Path, help="New plugin data.json for local preferences")
    args = parser.parse_args()
    order, settings = convert(args.vault.resolve())
    for path, data in [(args.output, order), (args.settings_output, settings)]:
        if path:
            with path.open("x", encoding="utf-8") as output:
                json.dump(data, output, ensure_ascii=False, indent=2)
                output.write("\n")
