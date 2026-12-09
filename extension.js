const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const proxy = require('./proxy');

// <scheme>://devinjones812.vscode-bridge/<action>?...
//   /browser?url=http://localhost:5173&column=left|beside[&control=1]   control: open through a proxy that vsc can drive
//   /progress?file=/tmp/run.log&title=Deploy   status bar item; ends on a last line "DONE" or "FAILED ..."
//   /tail?file=/tmp/run.log&title=Deploy
//   every action also takes ack=<temp file named vscode-bridge-ack-*>; the result is written there for vsc.
// Any web page can open these links, so: http(s) URLs only, no commands, only log files, and acks only to vsc's temp files.
// control=1 proxies only http://localhost pages, and running code in them needs the token in ~/.vscode-bridge/control.json.

const TEMP_DIRS = [os.tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders']
  .map((d) => { try { return fs.realpathSync(d); } catch { return d; } });
const IDLE_LIMIT_MS = 30 * 60 * 1000;
let log = { info() {}, error() {} };

/** Real path of an allowed log file, or null: inside a temp folder, or named *.log. */
function allowedLog(file) {
  if (!file || !path.isAbsolute(file)) return null;
  let real;
  try { real = fs.realpathSync(file); } catch { real = path.resolve(file); }
  if (real.endsWith('.log') || inTemp(real)) return real;
  return null;
}

function inTemp(real) {
  return TEMP_DIRS.some((d) => real.startsWith(d + path.sep));
}

/** Writes the result for vsc. Only to an existing temp file that vsc created. */
function ack(q, text) {
  const file = q.get('ack');
  if (!file || !path.isAbsolute(file)) return;
  try {
    const real = fs.realpathSync(file);
    if (!inTemp(real) || !path.basename(real).startsWith('vscode-bridge-ack-')) return log.error(`ack refused: ${real} (temp dirs: ${TEMP_DIRS.join(', ')})`);
    fs.writeFileSync(real, text + '\n');
  } catch (e) {
    log.error(`ack ${file}: ${e.message}`);
  }
}

function reject(q, msg) {
  ack(q, `error: ${msg}`);
  vscode.window.setStatusBarMessage(`$(error) VS Code Bridge: ${msg}`, 15000);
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
  let url = q.get('url') || '';
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return reject(q, `not an http(s) URL: ${url}`);
  let note = '';
  if (q.get('control') === '1') {
    try {
      const target = new URL(url);
      const port = await proxy.startProxy(target, log);
      proxy.writeControlFile(port, target);
      url = `http://localhost:${port}${target.pathname}${target.search}${target.hash}`;
      note = ` (control on, proxies ${target.origin})`;
    } catch (e) {
      return reject(q, `control: ${e.message}`);
    }
  }
  const viewColumn = q.get('column') === 'left' ? vscode.ViewColumn.One : vscode.ViewColumn.Beside;
  // Simple Browser opens a new tab on every call; keep only one.
  const old = vscode.window.tabGroups.all.flatMap((g) => g.tabs)
    .filter((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.includes('simpleBrowser'));
  if (old.length) await vscode.window.tabGroups.close(old, true);
  try {
    await vscode.commands.executeCommand('simpleBrowser.api.open', vscode.Uri.parse(url), { viewColumn, preserveFocus: true });
  } catch {
    try {
      await vscode.commands.executeCommand('simpleBrowser.show', url);
    } catch (e) {
      return reject(q, `could not open Simple Browser: ${e.message}`);
    }
  }
  ack(q, `ok: opened ${url}${note}`);
}

/**
 * A status bar item (bottom left), not a notification: notifications cover the bottom right,
 * where chat panels such as Claude Code keep their input box. Click it to open the log.
 */
function showProgress(q) {
  const file = allowedLog(q.get('file'));
  if (!file) return reject(q, 'progress needs an absolute path to a *.log file or a file in a temp folder');
  const title = q.get('title') || 'Running';
  const started = Date.now();
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1000);
  item.command = { command: 'vscodeBridge.openLog', title: 'Open log', arguments: [file, title] };
  const set = (icon, text, tooltip) => { item.text = `$(${icon}) ${title}${text ? ': ' + text : ''}`; item.tooltip = tooltip || `${title}: click to open the log`; };
  set('sync~spin', 'starting');
  item.show();
  ack(q, `ok: progress "${title}" follows ${file}`);

  // Status bar items have no close button, so clicking a finished item opens the log and removes it.
  const end = (ok, text) => {
    clearInterval(timer);
    const id = `vscodeBridge.finished.${Date.now()}.${Math.random().toString(36).slice(2)}`;
    const cmd = vscode.commands.registerCommand(id, () => {
      log.info(`dismissed: ${title}`);
      remove();
      try { openTail(file, title); } catch (e) { log.error(`open log ${file}: ${e.message}`); }
    });
    const remove = () => { cmd.dispose(); item.dispose(); };
    item.command = id;
    set(ok ? 'check' : 'error', text, `${title}: ${text}. Click to open the log and dismiss.`);
    if (ok) return setTimeout(remove, 15000);
    item.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
    setTimeout(remove, 10 * 60 * 1000);
  };
  const timer = setInterval(() => {
    const t = readTail(file);
    if (!t) {
      if (Date.now() - started > IDLE_LIMIT_MS) end(false, 'log never appeared');
      return;
    }
    if (/^DONE\b/.test(t.line)) return end(true, 'done');
    if (/^FAILED\b/.test(t.line)) return end(false, t.line.slice(0, 80));
    if (Date.now() - t.mtime > IDLE_LIMIT_MS) return end(false, 'no output for 30 min');
    const pct = t.line.match(/(\d{1,3})%/);
    set('sync~spin', pct ? `${Math.min(100, Number(pct[1]))}%` : t.line.slice(0, 50), t.line);
  }, 1000);
}

function openTail(file, name) {
  const existing = vscode.window.terminals.find((t) => t.name === name);
  if (existing) existing.dispose();
  const term = vscode.window.createTerminal({ name, shellPath: 'tail', shellArgs: ['-n', '200', '-F', file] });
  term.show(true);
}

function tail(q) {
  const file = allowedLog(q.get('file'));
  if (!file) return reject(q, 'tail needs an absolute path to a *.log file or a file in a temp folder');
  const name = q.get('title') || path.basename(file);
  openTail(file, name);
  ack(q, `ok: terminal "${name}" follows ${file}`);
}

exports.activate = (context) => {
  log = vscode.window.createOutputChannel('VS Code Bridge', { log: true });
  context.subscriptions.push(log);
  proxy.restoreLast(log);
  context.subscriptions.push(vscode.commands.registerCommand('vscodeBridge.openLog', (file, name) => {
    if (allowedLog(file)) openTail(file, name);
  }));
  context.subscriptions.push(vscode.window.registerUriHandler({
    handleUri(uri) {
      log.info(`link: ${uri.toString(true)}`);
      const q = new URLSearchParams(uri.query);
      const action = uri.path.replace(/^\/+|\/+$/g, '');
      if (action === 'browser') return openBrowser(q);
      if (action === 'progress') return showProgress(q);
      if (action === 'tail') return tail(q);
      reject(q, `unknown action "${action}"`);
    },
  }));
};
exports.deactivate = () => proxy.stopAll();
