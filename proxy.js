const http = require('http');
const net = require('net');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

// A localhost proxy in front of a dev server. It adds client.js to every HTML page; the page then takes
// commands from vsc (POST /__bridge/run with the token) over Server-Sent Events and posts back the result.
// No vscode import, so it runs under plain node for testing.

const PREFIX = '/__bridge/';
const CONTROL_FILE = path.join(os.homedir(), '.vscode-bridge', 'control.json');
const CLIENT = fs.readFileSync(path.join(__dirname, 'client.js'));
const TAG = `<script src="${PREFIX}client.js"></script>`;
const TOKEN_FILE = path.join(os.homedir(), '.vscode-bridge', 'token');

/** One token per user, kept across restarts: vsc sends it, and only this user can read it. */
function loadToken() {
  try { return fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch {}
  fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true, mode: 0o700 });
  const t = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(TOKEN_FILE, t, { mode: 0o600 });
  return t;
}
const token = loadToken();
const proxies = new Map();

const isLoopback = (u) => ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
}

function listenOn(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(server.address().port); });
  });
}

/**
 * localhost is both 127.0.0.1 and ::1, and a port can be free on one and taken on the other.
 * Listen on both, so a port another proxy holds counts as taken. Machines without IPv6 use IPv4 only.
 */
async function listen(make, port) {
  const v4 = make();
  const p = await listenOn(v4, port, '127.0.0.1');
  const v6 = make();
  try {
    await listenOn(v6, p, '::1');
    return { port: p, servers: [v4, v6] };
  } catch (e) {
    if (e.code === 'EADDRNOTAVAIL' || e.code === 'EAFNOSUPPORT') return { port: p, servers: [v4] };
    v4.close();
    throw e;
  }
}

/**
 * Starts (or reuses) the proxy for target's origin and returns its port. Target must be http on loopback.
 * exactPort: use only that port (to bring back a proxy after a restart); throws if it is taken.
 */
async function startProxy(target, log = { info() {}, error() {} }, exactPort) {
  if (target.protocol !== 'http:' || !isLoopback(target)) throw new Error('control works only for http://localhost pages');
  const origin = target.origin;
  if (proxies.has(origin)) return proxies.get(origin).port;

  const clients = [];
  const pending = new Map();
  const states = new Map();
  let seq = 0;
  let self = '';

  function control(req, res) {
    const route = req.url.slice(PREFIX.length).split('?')[0];
    if (route === 'client.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
      return res.end(CLIENT);
    }
    if (route === 'events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(': connected\n\n');
      clients.push(res);
      log.info(`page connected (${clients.length} open)`);
      req.on('close', () => clients.splice(clients.indexOf(res), 1));
      return;
    }
    // Page state (storage, cookies) handed to the headless Chrome that takes a screenshot. Single use, 60 s.
    if (route === 'state' && req.method === 'POST') {
      return readBody(req).then((b) => {
        const id = crypto.randomBytes(16).toString('hex');
        states.set(id, b);
        setTimeout(() => states.delete(id), 60000);
        json(res, 200, { id });
      });
    }
    if (route === 'state') {
      const id = new URL(req.url, self).searchParams.get('id');
      const b = states.get(id);
      states.delete(id);
      if (!b) return json(res, 404, {});
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return res.end(b);
    }
    if (route === 'result' && req.method === 'POST') {
      return readBody(req).then((b) => {
        const { id, ok, value } = JSON.parse(b);
        const p = pending.get(id);
        if (p) { pending.delete(id); clearTimeout(p.timer); json(p.res, 200, { ok, value }); }
        res.end();
      }).catch(() => json(res, 400, {}));
    }
    if (route === 'run' && req.method === 'POST') {
      // The token keeps other web pages (which can reach localhost) from running code in this page.
      if (req.headers['x-bridge-token'] !== token) return json(res, 403, { ok: false, value: 'wrong token' });
      return readBody(req).then((b) => {
        const { js, timeout = 15000 } = JSON.parse(b);
        const client = clients[clients.length - 1];
        if (!client) return json(res, 200, { ok: false, value: 'no page connected: is the Simple Browser tab open?' });
        const id = ++seq;
        const timer = setTimeout(() => {
          pending.delete(id);
          json(res, 200, { ok: false, value: `no answer in ${timeout / 1000} s (the page may have reloaded)` });
        }, timeout);
        pending.set(id, { res, timer });
        client.write(`data: ${JSON.stringify({ id, js, timeout })}\n\n`);
      }).catch((e) => json(res, 400, { ok: false, value: e.message }));
    }
    json(res, 404, {});
  }

  function forward(req, res) {
    const headers = { ...req.headers, host: target.host };
    delete headers['accept-encoding'];
    if (headers.origin === self) headers.origin = origin;
    if (headers.referer) headers.referer = headers.referer.replace(self, origin);
    const up = http.request({ hostname: target.hostname, port: target.port || 80, method: req.method, path: req.url, headers }, (ur) => {
      const h = { ...ur.headers };
      if (h.location) h.location = h.location.replace(origin, self);
      if (!(h['content-type'] || '').includes('text/html')) {
        res.writeHead(ur.statusCode, h);
        return ur.pipe(res);
      }
      const chunks = [];
      ur.on('data', (c) => chunks.push(c));
      ur.on('end', () => {
        let html = Buffer.concat(chunks).toString('utf8');
        html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + TAG) : TAG + html;
        delete h['transfer-encoding'];
        h['content-length'] = Buffer.byteLength(html);
        res.writeHead(ur.statusCode, h);
        res.end(html);
      });
    });
    up.on('error', (e) => {
      if (res.headersSent) return res.destroy();
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end(`VS Code Bridge: ${origin} did not answer (${e.message})`);
    });
    req.pipe(up);
  }

  // WebSockets (Vite hot reload) pass through as raw bytes.
  function upgrade(req, socket, head) {
    const up = net.connect(Number(target.port) || 80, target.hostname, () => {
      const headers = { ...req.headers, host: target.host };
      if (headers.origin === self) headers.origin = origin;
      let s = `${req.method} ${req.url} HTTP/1.1\r\n`;
      for (const [k, v] of Object.entries(headers)) for (const x of [].concat(v)) s += `${k}: ${x}\r\n`;
      up.write(s + '\r\n');
      if (head.length) up.write(head);
      up.pipe(socket);
      socket.pipe(up);
    });
    up.on('error', () => socket.destroy());
    socket.on('error', () => up.destroy());
  }

  const make = () => http.createServer((req, res) => (req.url.startsWith(PREFIX) ? control(req, res) : forward(req, res)))
    .on('upgrade', upgrade);

  const wanted = Number(target.port || 80) + 10000;
  let bound;
  if (exactPort) bound = await listen(make, exactPort);
  else try { bound = await listen(make, wanted <= 65535 ? wanted : 0); } catch { bound = await listen(make, 0); }
  const { port, servers } = bound;
  self = `http://localhost:${port}`;
  proxies.set(origin, { port, servers });
  log.info(`proxy ${self} -> ${origin}`);
  return port;
}

/** Points vsc at this proxy: the last page opened with control wins. */
function writeControlFile(port, target) {
  fs.mkdirSync(path.dirname(CONTROL_FILE), { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONTROL_FILE, JSON.stringify({ port, token, target: target.origin }) + '\n', { mode: 0o600 });
  fs.chmodSync(CONTROL_FILE, 0o600);
}

/** After an editor restart: start the last proxy again on its port, so open pages reconnect without a reload. */
async function restoreLast(log) {
  let saved;
  try { saved = JSON.parse(fs.readFileSync(CONTROL_FILE, 'utf8')); } catch { return; }
  const target = new URL(saved.target);
  try {
    const port = await startProxy(target, log, saved.port);
    writeControlFile(port, target);
  } catch (e) {
    log.info(`not restoring proxy on ${saved.port}: ${e.message} (another window may have it)`);
  }
}

function stopAll() {
  for (const { servers } of proxies.values()) servers.forEach((s) => s.close());
  proxies.clear();
}

module.exports = { startProxy, writeControlFile, restoreLast, stopAll };
