# VS Code Bridge

Lets AI agents (Claude Code, Codex, and others) open your `localhost` app in VS Code or Cursor, beside the code, and drive it: click, type, read, phone-width view, screenshots. It also shows progress bars and log tails for long commands.

VS Code's own browser tools work only for GitHub Copilot, so this extension adds a `vscode://` link handler and a localhost proxy that `skill/vsc` calls.

## Install

Needs Node.js 22+, Chrome (for screenshots), and the `code` or `cursor` command.

```sh
git clone https://github.com/devinjones812/vscode-bridge.git
cd vscode-bridge && ./install.sh
```

Then run "Developer: Reload Window". Run `~/.claude/skills/vscode-bridge/vsc` to list the commands.

## Safety

Links accept only http(s) URLs, run no commands, and read only `.log` or temp files. The proxy serves only localhost, and running code in a page needs a token that only your user can read (`~/.vscode-bridge/token`).

macOS and Linux. MIT license.
