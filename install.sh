#!/usr/bin/env bash
# Install the Herdr Telescope mod into herdr-app.
#
#   ./install.sh          copy into ~/.config/herdr-app/mods/herdr-telescope and check it
#   ./install.sh --bind   also bind cmd-p (macOS) and ctrl-shift-k (Linux/Windows)
#                         to mod.open:herdr-telescope in keys.json
#
# HERDR_APP_HOME selects another herdr-app home. keys.json is backed up first.
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/mods/herdr-telescope"
HOME_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
DEST="$HOME_DIR/mods/herdr-telescope"

mkdir -p "$DEST"
cp "$SRC"/*.js "$SRC/mod.json" "$DEST/"
echo "installed -> $DEST"

herdr-app check "$DEST"

if [[ "${1:-}" == "--bind" ]]; then
  KEYS="$HOME_DIR/keys.json"
  if [[ ! -f "$KEYS" ]]; then
    echo "no keys.json at $KEYS; add \"mod.open:herdr-telescope\" to its global section by hand" >&2
    exit 1
  fi
  BACKUP="$KEYS.bak-herdr-telescope-$(date +%Y%m%d-%H%M%S)"
  cp "$KEYS" "$BACKUP"
  python3 - "$KEYS" <<'PY'
import json
import pathlib
import sys

path = pathlib.Path(sys.argv[1])
data = json.loads(path.read_text())
global_keys = data.setdefault("global", {})
updated = {}
for key, value in global_keys.items():
    updated[key] = value
    if key == "ctrl-shift-k":
        updated["cmd-p"] = "mod.open:herdr-telescope"
# The picker's old Linux/Windows key becomes Herdr Telescope's go-to key.
updated["ctrl-shift-k"] = "mod.open:herdr-telescope"
# cmd-p is the macOS go-to key; add it next to ctrl-shift-k if it wasn't there.
updated.setdefault("cmd-p", "mod.open:herdr-telescope")
data["global"] = updated
path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
PY
  echo "cmd-p and ctrl-shift-k -> herdr-telescope (backup: $BACKUP)"
fi
