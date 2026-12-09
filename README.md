# VS Code Bridge

Lets AI agents (Claude Code, Codex, and others) open your `localhost` app in VS Code or Cursor, beside the code, and drive it: click, type, read, phone-width view, screenshots. It also shows progress bars and log tails for long commands.

VS Code's own browser tools work only for GitHub Copilot, so this extension adds a local server in each window, a `vscode://` link handler as fallback, and a localhost proxy that `skill/vsc` calls. The server needs no Allow prompt; `vsc` sends each command to the window open on the current folder, else the last focused one. VS Code still comes forward the first time Simple Browser loads a page in a window, so after `vsc browser` (and after a link) `vsc` puts your previous app back (macOS).

## Install

Needs Node.js 22+, Chrome (for screenshots), and the `code` or `cursor` command.

```sh
git clone https://github.com/devinjones812/vscode-bridge.git
cd vscode-bridge && ./install.sh
```

Then run "Developer: Reload Window". Run `~/.claude/skills/vscode-bridge/vsc` to list the commands.

## Safety

The server listens on 127.0.0.1 and needs the token in its window file (`~/.vscode-bridge/windows/`, readable only by you). Links accept only http(s) URLs, run no commands, and read only `.log` or temp files. The proxy serves only localhost, and running code in a page needs a token that only your user can read (`~/.vscode-bridge/token`).

macOS and Linux. MIT license.
