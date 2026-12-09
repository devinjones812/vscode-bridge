// Added to every page served through the VS Code Bridge proxy. Runs commands from vsc and posts back the result.
(() => {
  if (window.__vscodeBridge) return;

  // Screenshot copy (headless Chrome): take the open page's storage and cookies before the app runs, and take no commands.
  const shotId = new URL(location.href).searchParams.get('__bridge_state');
  if (shotId) {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', `/__bridge/state?id=${shotId}`, false);
    xhr.send();
    if (xhr.status === 200) {
      const st = JSON.parse(xhr.responseText);
      for (const [k, v] of Object.entries(st.local)) localStorage.setItem(k, v);
      for (const [k, v] of Object.entries(st.session)) sessionStorage.setItem(k, v);
      for (const c of st.cookie.split('; ').filter(Boolean)) document.cookie = c;
      history.replaceState(history.state, '', st.url);
    }
    return;
  }

  const AsyncFunction = (async () => {}).constructor;

  const visible = (el) => el.getClientRects().length > 0;
  const label = (el) => (el.matches('input, textarea, select')
    ? el.getAttribute('aria-label') || el.placeholder || el.name || ''
    : el.innerText || el.getAttribute('aria-label') || '').trim().toLowerCase();

  /** CSS selector, or text=Words: the innermost visible element whose text (or input label) is Words; else contains it. */
  function find(sel) {
    if (!sel.startsWith('text=')) return document.querySelector(sel);
    const want = sel.slice(5).trim().toLowerCase();
    const all = [...document.body.querySelectorAll('*')].filter(visible);
    for (const match of [(t) => t === want, (t) => t.includes(want)]) {
      const hits = all.filter((el) => match(label(el)));
      const inner = hits.filter((el) => !hits.some((o) => o !== el && el.contains(o)));
      if (inner.length) return inner[0];
    }
    return null;
  }

  function must(sel) {
    const el = find(sel);
    if (!el) throw new Error(`nothing matches ${sel}`);
    return el;
  }

  const describe = (el) => `<${el.tagName.toLowerCase()}> ${(el.innerText || el.value || el.placeholder || '').trim().slice(0, 60)}`;

  // Remembers phone view for this tab, so a reload keeps the frame.
  const PHONE_KEY = '__vscodeBridgePhone';

  const bridge = (window.__vscodeBridge = {
    find,
    click(sel) {
      const el = must(sel);
      el.scrollIntoView({ block: 'center' });
      el.click();
      return `clicked ${describe(el)}`;
    },
    /** Sets the value the way React sees it (native setter plus input event). */
    type(sel, text) {
      let el = must(sel);
      if (el.control) el = el.control;
      el.focus();
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return `typed into ${describe(el)}`;
    },
    text(sel) {
      return (sel ? must(sel) : document.body).innerText;
    },
    /** Shows the page in a phone-width frame inside the top page, or 'off' to go back. Never nests frames. */
    phone(width) {
      let top = window;
      while (top.parent !== top) { try { top.parent.document; top = top.parent; } catch { break; } }
      const frame = top.document.querySelector('iframe[data-vscode-bridge-phone]');
      if (width === 'off') {
        top.sessionStorage.removeItem(PHONE_KEY);
        if (!frame) return 'not in phone view';
        top.location.replace(frame.contentWindow.location.href);
        return 'phone view off';
      }
      top.sessionStorage.setItem(PHONE_KEY, width);
      if (frame) { frame.style.width = `${width}px`; return `phone view ${width}px`; }
      // The outer page keeps its script after document.write; it stops taking commands so they go to the frame.
      if (top.__vscodeBridge) top.__vscodeBridge.detach();
      const url = top.location.href;
      const d = top.document;
      d.open();
      d.write(`<body style="margin:0;background:#222;display:flex;justify-content:center;padding:16px"><iframe data-vscode-bridge-phone src="${url}" style="flex:none;width:${width}px;height:calc(100vh - 32px);max-height:900px;border:0;border-radius:24px;background:#fff"></iframe></body>`);
      d.close();
      return `phone view ${width}px`;
    },
    /** Saves this page's address, size and storage on the proxy for vsc shot; returns where to load it. */
    async snapshot() {
      const st = { url: location.href, local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie };
      const { id } = await (await fetch('/__bridge/state', { method: 'POST', body: JSON.stringify(st) })).json();
      const u = new URL(location.href);
      u.searchParams.set('__bridge_state', id);
      return { url: u.href, width: innerWidth, height: innerHeight };
    },
    async wait(sel, ms = 10000) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const el = find(sel);
        if (el && visible(el)) return `found ${describe(el)}`;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error(`${sel} did not appear in ${ms / 1000} s`);
    },
  });

  function serialize(v) {
    if (v === undefined) return null;
    if (v instanceof Element) return describe(v);
    try { return JSON.parse(JSON.stringify(v)); } catch { return String(v); }
  }

  const reply = (id, ok, value) => fetch('/__bridge/result', { method: 'POST', body: JSON.stringify({ id, ok, value }) });

  const onCommand = async (e) => {
    const { id, js } = JSON.parse(e.data);
    try {
      let fn;
      try { fn = new AsyncFunction('bridge', `return (${js}\n)`); } catch { fn = new AsyncFunction('bridge', js); }
      reply(id, true, serialize(await fn(bridge)));
    } catch (err) {
      reply(id, false, String((err && err.message) || err));
    }
  };

  // The proxy stops when the editor restarts; keep trying so the page reconnects when it is back.
  let es;
  let detached = false;
  const connect = () => {
    if (detached) return;
    es = new EventSource('/__bridge/events');
    es.onmessage = onCommand;
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) setTimeout(connect, 2000); };
  };
  bridge.detach = () => { detached = true; es.close(); };
  connect();

  // A reload (Cmd+R in Simple Browser) loads the top page bare; put the phone frame back.
  const phoneWidth = window.top === window && sessionStorage.getItem(PHONE_KEY);
  if (phoneWidth) addEventListener('load', () => bridge.phone(phoneWidth), { once: true });
})();
