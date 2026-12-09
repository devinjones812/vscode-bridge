# VS Code Bridge

Lets terminal tools and AI agents (Claude Code, Codex, and others) open things in VS Code or Cursor:

- a page, such as your `localhost` dev server, in Simple Browser, which the agent can optionally drive (click, type, read, run JavaScript)
- a status bar progress item that follows a log file
- a terminal that follows a log file

## Why

UI work needs a `localhost` preview beside the code, and long commands need a visible progress bar. VS Code has no command-line way to open either, and we found no extension that does. Faking keystrokes can type into the wrong window. This extension adds a `vscode://` link handler instead, and `skill/vsc` calls it.

## Install

Ask your agent:

> Install https://github.com/devinjones812/vscode-bridge: clone it to `~/vscode-bridge`, run `./install.sh`, then check it with `~/.claude/skills/vscode-bridge/vsc browser http://example.com`.

Or by hand (needs Node.js and the `code` or `cursor` command):

```sh
git clone https://github.com/devinjones812/vscode-bridge.git
cd vscode-bridge && ./install.sh
```

This installs the extension into each editor it finds and links `skill/` into `~/.claude/skills/vscode-bridge`. After an update, run "Developer: Restart Extension Host" in open windows (this also restarts agents running in the editor). The first time, allow the editor to open the link.

## Use

```sh
vsc browser http://localhost:5173 left   # left or beside
vsc browser --control http://localhost:5173 left   # also lets the commands below drive the page
vsc eval 'document.title'
vsc click 'text=Log In'                  # CSS selector or text=Words
vsc type 'input[type=email]' 'a@b.edu'
vsc text
vsc wait 'text=Welcome' 10
vsc phone                                # phone-width frame (390 px); vsc phone 360, vsc phone off
vsc shot                                 # PNG of the page, for agents that can read images
vsc progress /tmp/build.log "Build"
vsc tail /tmp/build.log "Build"
```

- `--control`: VS Code gives extensions no way into a Simple Browser page, so the extension serves the page through a localhost proxy (target port + 10000) that adds one script. That script takes commands from `vsc` and sends back the result. Only http://localhost pages. Hot reload passes through. `shot` loads a fresh copy in headless Chrome with the page's storage and cookies, so it needs Chrome or Chromium and Node.js 22+.
- `progress` shows the log's last line, or `NN%`, in the status bar (bottom left), away from chat panels. It ends when the last line is `DONE` or starts with `FAILED`. Click it to open the log; clicking a finished item also dismisses it.
- Each call prints the editor's answer: `ok: ...` (exit 0), `error: ...` (exit 1), or nothing after 10 s (exit 2: extension missing, or the link is waiting for your approval).

## Safety

Any web page can open a `vscode://` link, so the extension accepts only http(s) URLs, runs no commands, and reads only `.log` files or files in temp folders. `--control` proxies only localhost, and running code in the page needs a random token that only your user can read (`~/.vscode-bridge/control.json`).

## Platforms

macOS and Linux. Set `VSC_SCHEME=vscode|cursor|vscode-insiders` if the editor is detected wrong.

## License

MIT
