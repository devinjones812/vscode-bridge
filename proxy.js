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
const token = crypto.randomBytes(24).toString('hex');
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

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, 'localhost', () => { server.off('error', reject); resolve(server.address().port); });
  });
}

/** Starts (or reuses) the proxy for target's origin and returns its port. Target must be http on loopback. */
async function startProxy(target, log = { info() {}, error() {} }) {
  if (target.protocol !== 'http:' || !isLoopback(target)) throw new Error('control works only for http://localhost pages');
  const origin = target.origin;
  if (proxies.has(origin)) return proxies.get(origin).port;

  const clients = [];
  const pending = new Map();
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

  const server = http.createServer((req, res) => (req.url.startsWith(PREFIX) ? control(req, res) : forward(req, res)));

  // WebSockets (Vite hot reload) pass through as raw bytes.
  server.on('upgrade', (req, socket, head) => {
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
  });

  const wanted = Number(target.port || 80) + 10000;
  let port;
  try { port = await listen(server, wanted <= 65535 ? wanted : 0); } catch { port = await listen(server, 0); }
  self = `http://localhost:${port}`;
  proxies.set(origin, { port, server });
  log.info(`proxy ${self} -> ${origin}`);
  return port;
}

/** Points vsc at this proxy: the last page opened with control wins. */
function writeControlFile(port, target) {
  fs.mkdirSync(path.dirname(CONTROL_FILE), { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONTROL_FILE, JSON.stringify({ port, token, target: target.origin }) + '\n', { mode: 0o600 });
  fs.chmodSync(CONTROL_FILE, 0o600);
}

function stopAll() {
  for (const { server } of proxies.values()) server.close();
  proxies.clear();
}

module.exports = { startProxy, writeControlFile, stopAll };
