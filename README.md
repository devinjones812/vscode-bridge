# VS Code Bridge

Lets terminal tools and AI agents (Claude Code, Codex, and others) open things in VS Code or Cursor:

- a page, such as your `localhost` dev server, in Simple Browser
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
vsc progress /tmp/build.log "Build"
vsc tail /tmp/build.log "Build"
```

- `progress` shows the log's last line, or `NN%`, in the status bar (bottom left), away from chat panels. It ends when the last line is `DONE` or starts with `FAILED`. Click it to open the log; clicking a finished item also dismisses it.
- Each call prints the editor's answer: `ok: ...` (exit 0), `error: ...` (exit 1), or nothing after 10 s (exit 2: extension missing, or the link is waiting for your approval).

## Safety

Any web page can open a `vscode://` link, so the extension accepts only http(s) URLs, runs no commands, and reads only `.log` files or files in temp folders.

## Platforms

macOS and Linux. Set `VSC_SCHEME=vscode|cursor|vscode-insiders` if the editor is detected wrong.

## License

MIT
