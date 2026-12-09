#!/bin/sh
# Installs the extension into every editor CLI found (code, cursor, code-insiders)
# and links the skill into ~/.claude/skills.
set -eu
cd "$(dirname "$0")"
REPO=$(pwd)

command -v npx >/dev/null || { echo "Needs Node.js (npx) to package the extension." >&2; exit 1; }
npx -y @vscode/vsce package --allow-missing-repository -o vscode-bridge.vsix >/dev/null
echo "Packaged vscode-bridge.vsix"

found=0
for cli in code cursor code-insiders; do
  if command -v "$cli" >/dev/null 2>&1; then
    "$cli" --install-extension vscode-bridge.vsix --force >/dev/null 2>&1 && echo "Installed in $cli" && found=1
  fi
done
[ $found = 1 ] || echo "No editor CLI found. In VS Code: Extensions > ... > Install from VSIX, pick vscode-bridge.vsix."

mkdir -p "$HOME/.claude/skills"
dest="$HOME/.claude/skills/vscode-bridge"
if [ -L "$dest" ] || [ ! -e "$dest" ]; then
  ln -sfn "$REPO/skill" "$dest"
  echo "Linked skill: $dest -> $REPO/skill"
else
  echo "Skipped skill: $dest exists and is not a link. Remove it and run again."
fi
echo "To load this version in an open window, run \"Developer: Reload Window\" (Cmd/Ctrl+Shift+P); Restart Extension Host does not pick up a new version."
echo "That also restarts AI agents running in the editor; finish their work first."
