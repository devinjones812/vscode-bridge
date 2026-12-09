# VS Code Bridge

Lets terminal tools and AI coding agents (Claude Code, Codex, and others) open things inside VS Code or Cursor:

- a page (for example your `localhost` dev server) in Simple Browser,
- a status bar progress item (bottom left) that follows a log file,
- a terminal that follows a log file.

## Why

UI work in VS Code needs a `localhost` preview beside the code, and long commands need a visible progress bar. An agent in the terminal could not open either: VS Code has no command-line way to open Simple Browser, and we found no extension that does it. The only workaround was faking keystrokes, which can type into the wrong window.

This extension adds a `vscode://` link handler that opens them directly, and `skill/vsc` calls it.

## Install with an AI agent

Paste this into Claude Code, Codex, Cursor, or another coding agent:

> Install VS Code Bridge from https://github.com/devinjones812/vscode-bridge: clone it to `~/vscode-bridge`, run `./install.sh`, then open http://example.com in VS Code with `~/.claude/skills/vscode-bridge/vsc browser http://example.com` to check it works.

## Install by hand

Needs Node.js and the `code` or `cursor` command.

```sh
git clone https://github.com/devinjones812/vscode-bridge.git
cd vscode-bridge
./install.sh
```

After an update, run "Developer: Restart Extension Host" in open windows. This also restarts AI agents running inside the editor.

This installs the extension into each editor it finds and links `skill/` into `~/.claude/skills/vscode-bridge`, so Claude Code uses it when you ask to "open localhost in VS Code".

## Use

```sh
~/.claude/skills/vscode-bridge/vsc browser http://localhost:5173 left
~/.claude/skills/vscode-bridge/vsc progress /tmp/build.log "Build"
~/.claude/skills/vscode-bridge/vsc tail /tmp/build.log "Build"
```

`progress` puts an item in the status bar (bottom left), not a pop-up, so it does not cover chat panels in the bottom right. It shows the log's last line, or `NN%` if the line has one. It ends when the last line is `DONE` or starts with `FAILED`. Click it to open the log.

Each `vsc` call prints the editor's answer: `ok: ...` (exit 0), `error: ...` (exit 1), or nothing after 10 seconds (exit 2: the extension is missing, or the editor is waiting for you to allow the link). An agent can tell whether its action worked.

The first time, the editor asks whether to let the extension open the link. Allow it.

## Safety

Any web page can open a `vscode://` link, so the extension accepts only http(s) URLs, runs no commands, and reads only files that end in `.log` or sit in a temp folder.

## Platforms

macOS and Linux. Set `VSC_SCHEME=vscode|cursor|vscode-insiders` if the editor is detected wrong.

## License

MIT
