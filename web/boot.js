// Starts the core worker and exposes window.fabro = { invoke, on, paths }. Kept tiny: the window must paint fast.
(function () {
  const T = window.__TAURI__;
  const listeners = new Map();
  const pending = new Map();
  let seq = 0, worker = null, ready = null;
  const schemeBase = () => {
    // Tauri: fabro://localhost/ on Linux/macOS, http://fabro.localhost/ on Windows.
    try { return T.core.convertFileSrc('', 'fabro'); } catch { return 'fabro://localhost/'; }
  };
  let tokenP = null, base = null;
  const token = () => (tokenP = tokenP || T.core.invoke('host_token'));
  // Main-thread host call (async only): accounts at boot, before the core worker exists.
  async function host(op, a) {
    if (!base) { base = schemeBase(); if (!base.endsWith('/')) base += '/'; }
    const r = await (await fetch(base + 'host', { method: 'POST', body: JSON.stringify({ t: await token(), op, a: a || {} }) })).json();
    if (!r.ok) throw Object.assign(new Error(r.error), { code: (/^([A-Z_]+)/.exec(r.error || '') || [])[1] });
    return r.v;
  }
  function start(modules) {
    ready = new Promise(async (resolve, reject) => {
      const tok = await token();
      const info = await T.core.invoke('boot_info');
      worker = new Worker('core/worker.js');
      worker.onmessage = (m) => {
        const d = m.data;
        if (d.ready !== undefined) { if (d.ready) { window.fabro.paths = d.paths; resolve(d); } else reject(new Error(d.error)); return; }
        if (d.ev) { for (const f of listeners.get(d.ev) || []) f(d.data); return; }
        const p = pending.get(d.id); if (!p) return; pending.delete(d.id);
        if (d.ok) p.resolve(d.v); else p.reject(Object.assign(new Error(d.error), { code: d.code }));
      };
      worker.onerror = (e) => reject(new Error(e.message));
      let b = schemeBase(); if (!b.endsWith('/')) b += '/';
      worker.postMessage({ init: { base: b, token: tok, version: info.version, modules } });
    });
    return ready;
  }
  window.fabro = {
    start, host,
    invoke: async (ch, ...args) => { await ready; const id = ++seq; return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ id, ch, args }); }); },
    on: (ev, f) => { (listeners.get(ev) || listeners.set(ev, []).get(ev)).push(f); return () => listeners.set(ev, listeners.get(ev).filter((x) => x !== f)); },
    tauri: T,
  };
})();
