---
name: vscode-bridge
description: Open and drive pages inside the user's VS Code or Cursor from the terminal. Use when the user asks to open/show a localhost or web page in their editor (Simple Browser, "to the left", "so I can see changes live"), to click, type, sign in, read, or screenshot that page, to show it at phone width, or to show a progress bar or live log in the editor while a long command runs. Never use osascript or other keystroke automation for this.
---

# VS Code Bridge

Run `vsc` (in this folder) with no arguments to list all commands.

- UI work: start the dev server in the background, then `vsc browser --control http://localhost:5173 left`. Without `--control` you can only show the page. The controlled page runs at port + 10000, with its own sign-in.
- Commands go to the last controlled page (in phone view, to the framed page). Chain them with `&&`: each exits 0 or 1.
- `eval` takes one expression, or statements with `return`. `bridge.click/type/text/wait` work inside it.
- After a save, `vsc wait` for the change before you read the page.
- For facts, use `text` or `eval`. When the look matters (layout, spacing, color, a blank page), use `shot`: about 440 tokens at phone width, 1,400 at `vsc shot 1280 800`. It loads a fresh copy, so open menus and typed text do not show.
- Long command: `{ cmd && echo DONE || echo "FAILED exit $?"; } > /tmp/x.log 2>&1 &`, then `vsc progress /tmp/x.log "Title"`.
- Never claim it opened without `ok:`. Exit 2 means the user must click Allow, or run `./install.sh` in the repo and then "Developer: Reload Window".
