// node shot.js <chrome> <url> <width> <height> <out.png>
// Headless Chrome over the DevTools protocol: load the page, wait until no request is pending and the DOM is quiet
// for 700 ms (max 15 s), save a PNG. A splash screen that waits on the network does not count as ready.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const [chrome, url, width, height, out] = process.argv.slice(2);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-bridge-chrome-'));
const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--use-mock-keychain',
  '--password-store=basic', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });

const quit = (code, msg) => {
  if (msg) console.error(`vsc shot: ${msg}`);
  proc.kill();
  setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true }); process.exit(code); }, 300);
};
setTimeout(() => quit(1, 'took more than 40 s'), 40000);

async function devtoolsPort() {
  const file = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100; i++) {
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').split('\n')[0];
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Chrome did not start');
}

(async () => {
  const port = await devtoolsPort();
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('no DevTools connection')); });
  let seq = 0;
  const waiting = new Map();
  let domReady;
  const domLoaded = new Promise((r) => { domReady = r; });
  const inflight = new Map();
  let netChanged = Date.now();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Page.domContentEventFired') domReady();
    if (m.method === 'Network.requestWillBeSent' && !['EventSource', 'WebSocket'].includes(m.params.type)) inflight.set(m.params.requestId, Date.now());
    if (m.method === 'Network.loadingFinished' || m.method === 'Network.loadingFailed') { inflight.delete(m.params.requestId); netChanged = Date.now(); }
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Emulation.setDeviceMetricsOverride', { width: +width, height: +height, deviceScaleFactor: 1, mobile: false });
  await send('Page.enable');
  await send('Network.enable');
  await send('Page.navigate', { url });
  await domLoaded;
  await send('Runtime.evaluate', { expression: `window.__shotLast = Date.now(); new MutationObserver(() => { window.__shotLast = Date.now(); })
    .observe(document, { subtree: true, childList: true, attributes: true, characterData: true });` });
  const start = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 100));
    const now = Date.now();
    // Requests open longer than 5 s are long polls; they do not hold the screenshot.
    const pending = [...inflight.values()].some((t) => now - t < 5000);
    const { result } = await send('Runtime.evaluate', { expression: 'Date.now() - window.__shotLast' });
    if ((!pending && now - netChanged > 300 && result.value > 700) || now - start > 15000) break;
  }
  await send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out, Buffer.from(data, 'base64'));
  quit(0);
})().catch((e) => quit(1, e.message));
