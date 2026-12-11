// CommonJS in the worker: the modules ported from src/main keep `require` and `module.exports`.
// Node built-ins map to shims (host-backed). Sources are fetched synchronously once, then cached.
/* global self */
(function () {
  const cache = new Map();
  const shims = {
    fs: 'shims/fs.js', path: 'shims/path.js', os: 'shims/os.js', crypto: 'shims/crypto.js', events: 'shims/events.js',
    child_process: 'shims/child_process.js', 'node:sqlite': 'shims/sqlite.js', buffer: 'shims/buffer.js', electron: 'shims/electron.js',
    util: 'shims/util.js', url: 'shims/url.js',
  };
  const coreBase = new URL('./', self.location.href).href;
  function fetchText(url) {
    const x = new XMLHttpRequest(); x.open('GET', url, false);
    try { x.send(); } catch { return null; }
    return x.status === 200 || (x.status === 0 && x.responseText) ? x.responseText : null;
  }
  function resolve(spec, from) {
    if (spec.startsWith('node:') && spec !== 'node:sqlite') spec = spec.slice(5);
    if (spec === 'fs/promises') return { builtin: 'fs', sub: 'promises' };
    if (shims[spec]) return { url: coreBase + shims[spec] };
    if (!/^\.{0,2}\//.test(spec)) { const e = new Error(`Cannot find module '${spec}' (not available in Fabro's core)`); e.code = 'MODULE_NOT_FOUND'; throw e; }
    const base = new URL(spec, from).href;
    for (const c of [base, base + '.js', base + '.json', base + '/index.js']) {
      if (cache.has(c)) return { url: c };
      if (/\.(js|json)$/.test(c)) { const t = fetchText(c); if (t != null) { cache.set(c + '#src', t); return { url: c }; } }
    }
    const e = new Error(`Cannot find module '${spec}' from ${from}`); e.code = 'MODULE_NOT_FOUND'; throw e;
  }
  function load(url) {
    if (cache.has(url)) return cache.get(url).exports;
    const src = cache.get(url + '#src') ?? fetchText(url);
    cache.delete(url + '#src');
    if (src == null) throw new Error('Cannot load ' + url);
    const module = { exports: {}, id: url, filename: url };
    cache.set(url, module);
    if (url.endsWith('.json')) { module.exports = JSON.parse(src); return module.exports; }
    const dirname = url.slice(0, url.lastIndexOf('/'));
    const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', src + '\n//# sourceURL=' + url);
    try { fn.call(module.exports, module.exports, makeRequire(url), module, url, dirname); } catch (e) { cache.delete(url); throw e; }
    return module.exports;
  }
  function makeRequire(from) {
    const r = (spec) => { const res = resolve(spec, from); if (res.builtin) return load(coreBase + shims[res.builtin])[res.sub]; return load(res.url); };
    r.resolve = (spec) => { const res = resolve(spec, from); return res.url; };
    r.cache = cache;
    return r;
  }
  self.require = makeRequire(coreBase + 'worker.js');
})();
