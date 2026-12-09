// Added to every page served through the VS Code Bridge proxy. Runs commands from vsc and posts back the result.
(() => {
  if (window.__vscodeBridge) return;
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

  new EventSource('/__bridge/events').onmessage = async (e) => {
    const { id, js } = JSON.parse(e.data);
    try {
      let fn;
      try { fn = new AsyncFunction('bridge', `return (${js}\n)`); } catch { fn = new AsyncFunction('bridge', js); }
      reply(id, true, serialize(await fn(bridge)));
    } catch (err) {
      reply(id, false, String((err && err.message) || err));
    }
  };
})();
