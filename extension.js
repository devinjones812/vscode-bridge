const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');

// <scheme>://devinjones812.vscode-bridge/<action>?...
//   /browser?url=http://localhost:5173&column=left|beside
//   /progress?file=/tmp/run.log&title=Deploy   ends on a last line "DONE" or "FAILED ..."
//   /tail?file=/tmp/run.log&title=Deploy
// Any web page can open these links, so: http(s) URLs only, no commands, and only log files.

const TEMP_DIRS = [os.tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders']
  .map((d) => { try { return fs.realpathSync(d); } catch { return d; } });
const IDLE_LIMIT_MS = 30 * 60 * 1000;

/** Real path of an allowed log file, or null: inside a temp folder, or named *.log. */
function allowedLog(file) {
  if (!file || !path.isAbsolute(file)) return null;
  let real;
  try { real = fs.realpathSync(file); } catch { real = path.resolve(file); }
  if (real.endsWith('.log') || TEMP_DIRS.some((d) => real.startsWith(d + path.sep))) return real;
  return null;
}

function reject(msg) {
  vscode.window.showErrorMessage(`VS Code Bridge: ${msg}`);
}

function readTail(file) {
  try {
    const stat = fs.statSync(file);
    const size = Math.min(stat.size, 8192);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(size);
    fs.readSync(fd, buf, 0, size, stat.size - size);
    fs.closeSync(fd);
    const lines = buf.toString('utf8').replace(/\r/g, '\n').trimEnd().split('\n');
    return { line: lines[lines.length - 1] || '', mtime: stat.mtimeMs };
  } catch {
    return null;
  }
}

async function openBrowser(q) {
  const url = q.get('url') || '';
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return reject(`not an http(s) URL: ${url}`);
  const viewColumn = q.get('column') === 'left' ? vscode.ViewColumn.One : vscode.ViewColumn.Beside;
  try {
    await vscode.commands.executeCommand('simpleBrowser.api.open', vscode.Uri.parse(url), { viewColumn, preserveFocus: true });
  } catch {
    await vscode.commands.executeCommand('simpleBrowser.show', url);
  }
}

function showProgress(q) {
  const file = allowedLog(q.get('file'));
  if (!file) return reject('progress needs an absolute path to a *.log file or a file in a temp folder');
  const title = q.get('title') || 'Running';
  const started = Date.now();
  vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title, cancellable: true },
    (progress, token) => new Promise((resolve) => {
      let shown = 0;
      const timer = setInterval(() => {
        if (token.isCancellationRequested) return finish();
        const t = readTail(file);
        if (!t) {
          if (Date.now() - started > IDLE_LIMIT_MS) return finish(() => reject(`${title}: log never appeared`));
          return progress.report({ message: 'waiting for log…' });
        }
        if (/^DONE\b/.test(t.line)) return finish(() => vscode.window.showInformationMessage(`${title}: done`));
        if (/^FAILED\b/.test(t.line)) return finish(() => reject(`${title}: ${t.line}`));
        if (Date.now() - t.mtime > IDLE_LIMIT_MS) return finish(() => reject(`${title}: no log output for 30 minutes`));
        const pct = t.line.match(/(\d{1,3})%/);
        let increment;
        if (pct) {
          const now = Math.min(100, Number(pct[1]));
          if (now > shown) { increment = now - shown; shown = now; }
        }
        progress.report({ message: t.line.slice(0, 140), increment });
      }, 1000);
      function finish(after) { clearInterval(timer); resolve(); if (after) after(); }
    }),
  );
}

function tail(q) {
  const file = allowedLog(q.get('file'));
  if (!file) return reject('tail needs an absolute path to a *.log file or a file in a temp folder');
  const name = q.get('title') || path.basename(file);
  const existing = vscode.window.terminals.find((t) => t.name === name);
  if (existing) existing.dispose();
  const term = vscode.window.createTerminal({ name, shellPath: 'tail', shellArgs: ['-n', '200', '-F', file] });
  term.show(true);
}

exports.activate = (context) => {
  context.subscriptions.push(vscode.window.registerUriHandler({
    handleUri(uri) {
      const q = new URLSearchParams(uri.query);
      const action = uri.path.replace(/^\/+|\/+$/g, '');
      if (action === 'browser') return openBrowser(q);
      if (action === 'progress') return showProgress(q);
      if (action === 'tail') return tail(q);
      reject(`unknown action "${action}"`);
    },
  }));
};
exports.deactivate = () => {};
