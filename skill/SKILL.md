---
name: vscode-bridge
description: Open things inside the user's VS Code or Cursor from the terminal. Use when the user asks to open/show a localhost or web page in their editor (Simple Browser, "to the left", "so I can see changes live"), or to show a progress bar or live log in the editor while a long command runs. Never use osascript or other keystroke automation for this.
---

# VS Code Bridge

The `vscode-bridge` extension handles `vscode://devinjones812.vscode-bridge/...` links. Call it through `vsc` in this skill's folder (normally `~/.claude/skills/vscode-bridge/vsc`):

```sh
vsc browser http://localhost:5173 left     # Simple Browser, left or beside (default). Waits up to 30 s for the server.
vsc progress /tmp/build.log "Build"        # progress notification
vsc tail /tmp/build.log "Build"            # terminal that follows the log
```

- **browser**: start the dev server first (in the background). Only http(s) URLs.
- **progress**: shows the log's last line; `NN%` in it moves the bar. Ends when the last line is `DONE` or starts with `FAILED`, or after 30 minutes without output. Run the job like this, then call `vsc progress`:
  `{ cmd && echo DONE || echo "FAILED exit $?"; } > /tmp/build.log 2>&1 &`
- **tail**: for logs the user wants to read in full.
- Log files must end in `.log` or sit in a temp folder.

The editor is detected automatically; force one with `VSC_SCHEME=vscode|cursor|vscode-insiders`. The link goes to the editor window that last had focus. The first time, the editor asks to allow the extension to open the link.

If nothing appears: check the extension is installed (`code --list-extensions | grep vscode-bridge`, or `cursor ...`). If not, tell the user to run `./install.sh` in the vscode-bridge repo.
