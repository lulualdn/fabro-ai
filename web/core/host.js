// host: talks to the Rust core over the `fabro` URI scheme. Sync calls (sync XHR) exist only inside a worker,
// so the Node-style shims (fs.readFileSync, node:sqlite…) keep the ported code unchanged.
/* global self */
(function (root) {
  const H = { base: '', token: '' };
  function body(op, a) { return JSON.stringify({ t: H.token, op, a: a || {} }); }
  function unwrap(r, op) {
    if (r.ok) return r.v;
    const e = new Error(r.error || `host ${op} failed`);
    const m = /^(E[A-Z]+):/.exec(r.error || '');
    if (m) e.code = m[1];
    throw e;
  }
  H.init = (base, token) => { H.base = base; H.token = token; };
  H.callSync = (op, a) => {
    const x = new XMLHttpRequest();
    x.open('POST', H.base + 'host', false);
    x.send(body(op, a));
    if (x.status !== 200) throw new Error(`host ${op}: HTTP ${x.status}`);
    return unwrap(JSON.parse(x.responseText), op);
  };
  H.call = async (op, a) => {
    const r = await fetch(H.base + 'host', { method: 'POST', body: body(op, a) });
    return unwrap(await r.json(), op);
  };
  root.host = H;
})(typeof self !== 'undefined' ? self : globalThis);
