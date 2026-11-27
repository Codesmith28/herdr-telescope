#!/usr/bin/env bash
# Install the telescope mod into herdr-app.
#
#   ./install.sh          copy the mod into ~/.config/herdr-app/mods/telescope and check it
#   ./install.sh --bind   also rebind cmd-p (the go-to key) to it in keys.json
#
# HERDR_APP_HOME selects another herdr-app home. keys.json is backed up first.
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/telescope"
HOME_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
DEST="$HOME_DIR/mods/telescope"

mkdir -p "$DEST"
cp "$SRC"/*.js "$SRC/mod.json" "$DEST/"
echo "installed -> $DEST"

herdr-app check "$DEST"

if [[ "${1:-}" == "--bind" ]]; then
  KEYS="$HOME_DIR/keys.json"
  if grep -q '"mod.open:telescope"' "$KEYS"; then
    echo "keys.json already binds telescope"
  elif grep -q '"cmd-p": "mod.open:picker"' "$KEYS"; then
    cp "$KEYS" "$KEYS.bak-telescope"
    sed -i.tmp 's/"cmd-p": "mod.open:picker"/"cmd-p": "mod.open:telescope"/' "$KEYS" && rm -f "$KEYS.tmp"
    echo "cmd-p -> telescope (backup: $KEYS.bak-telescope)"
  else
    echo "cmd-p is not bound to the picker in $KEYS; add \"cmd-p\": \"mod.open:telescope\" to \"global\" by hand" >&2
    exit 1
  fi
fi
