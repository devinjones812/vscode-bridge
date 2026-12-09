---
name: vscode-bridge
description: Open things inside the user's VS Code or Cursor from the terminal. Use when the user asks to open/show a localhost or web page in their editor (Simple Browser, "to the left", "so I can see changes live"), or to show a progress bar or live log in the editor while a long command runs. Never use osascript or other keystroke automation for this.
---

# VS Code Bridge

The `vscode-bridge` extension handles `vscode://devinjones812.vscode-bridge/...` links. Call it through `vsc` in this skill's folder (normally `~/.claude/skills/vscode-bridge/vsc`):

```sh
vsc browser http://localhost:5173 left     # Simple Browser, left or beside (default). Waits up to 30 s for the server.
vsc browser --control http://localhost:5173 left   # same, through a proxy so the commands below can drive the page
vsc eval 'document.title'                  # run JS in the page, print the result
vsc click 'text=Log In'                    # CSS selector, or text=Words (visible text, or an input's label/placeholder)
vsc type 'input[type=email]' 'a@b.edu'     # fill an input (React sees it)
vsc text                                   # the page's visible text; vsc text '<selector>' for one element
vsc wait 'text=Welcome' 10                 # wait for an element (seconds, default 10)
vsc phone                                  # show the page in a 390 px phone frame; vsc phone 360 to resize; vsc phone off
vsc shot [width] [height]                  # PNG of the page (prints its path; read it to see it). ~3 s
vsc progress /tmp/build.log "Build"        # status bar progress, bottom left
vsc tail /tmp/build.log "Build"            # terminal that follows the log
```

- **browser**: start the dev server first (in the background). Only http(s) URLs.
- **--control**: use it when you must click, type, sign in, or read the page. localhost http pages only. The page opens at the target port + 10000 (5173 → 15173), so its sign-in and storage are separate from the plain port. Hot reload works through it. The commands go to the page opened last with --control, and the Simple Browser tab must stay open. `eval` returns the value of one expression; for several statements, write `return`. `await` works, and `bridge.click/type/text/wait/find` are available in eval. After an editor restart the extension starts the last proxy again on the same port, and open pages reconnect by themselves. In phone view, the commands go to the page inside the frame.
- **shot**: about 440 tokens for a phone screenshot and 1,400 for 1280×800, about the same as a long `vsc text`. Use `text` or `eval` for facts (words, values, sizes), and `shot` when the look matters: layout, spacing, colors, overlap, images, a blank page, or a check after a visual change. It loads a fresh copy of the page in headless Chrome with the same storage and cookies (so the same sign-in), at the panel's size, or the phone frame's in phone view; `vsc shot 1280 800` for desktop at any panel size. Open menus and typed text do not show. Needs Chrome or Chromium and Node.js 22+.
- **Chaining**: every command exits 0 on success and 1 on failure, so join steps with `&&` in one shell call; the chain stops at the first failure: `vsc type 'input[type=email]' a@b.edu && vsc click 'text=Log In' && vsc wait 'text=Messages' && vsc shot`. Each step takes about 40 ms. After you save a file, hot reload needs a moment: `vsc wait` for the new element before `eval` or `text`.
- **progress**: a status bar item (bottom left, away from chat panels) shows the log's last line or percent; click it to open the log; `NN%` in it moves the bar. Ends when the last line is `DONE` or starts with `FAILED`, or after 30 minutes without output. Run the job like this, then call `vsc progress`:
  `{ cmd && echo DONE || echo "FAILED exit $?"; } > /tmp/build.log 2>&1 &`
- **tail**: for logs the user wants to read in full.
- Each call prints the editor's answer: `ok: ...` (exit 0), `error: ...` (exit 1), or no answer after 10 s (exit 2: tell the user to click Allow in the editor, or install the extension). Report failures to the user; do not claim it opened without `ok`.
- Log files must end in `.log` or sit in a temp folder.

The editor is detected automatically; force one with `VSC_SCHEME=vscode|cursor|vscode-insiders`. The link goes to the editor window that last had focus. The first time, the editor asks to allow the extension to open the link.

If nothing appears: check the extension is installed (`code --list-extensions | grep vscode-bridge`, or `cursor ...`). If not, tell the user to run `./install.sh` in the vscode-bridge repo.
