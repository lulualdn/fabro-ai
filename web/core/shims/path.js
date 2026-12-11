// Minimal `path` (posix + win32), enough for the ported modules.
module.exports = (function make(win) {
  const sep = win ? '\\' : '/';
  const isSep = (c) => c === '/' || (win && c === '\\');
  const root = (p) => { if (win) { const m = /^([a-zA-Z]:)?[\\/]?/.exec(p)[0]; return m; } return p.startsWith('/') ? '/' : ''; };
  const isAbsolute = (p) => (win ? /^([a-zA-Z]:)?[\\/]/.test(p) : p.startsWith('/'));
  function normalize(p) {
    if (!p) return '.';
    const r = root(p); const parts = [];
    for (const s of p.slice(r.length).split(win ? /[\\/]+/ : /\/+/)) {
      if (!s || s === '.') continue;
      if (s === '..') { if (parts.length && parts[parts.length - 1] !== '..') parts.pop(); else if (!r) parts.push('..'); } else parts.push(s);
    }
    const out = (win ? r.replace(/\//g, '\\') : r) + parts.join(sep);
    return out || (r ? r : '.');
  }
  const join = (...a) => normalize(a.filter((x) => x !== '').join(sep));
  function resolve(...a) {
    let p = '';
    for (let i = a.length - 1; i >= 0 && !isAbsolute(p); i--) p = a[i] + (p ? sep + p : '');
    if (!isAbsolute(p)) p = (globalThis.process && process.cwd ? process.cwd() : '/') + sep + p;
    return normalize(p);
  }
  function basename(p, ext) {
    let s = p; while (s.length > 1 && isSep(s[s.length - 1])) s = s.slice(0, -1);
    let i = s.length - 1; while (i >= 0 && !isSep(s[i])) i--;
    let b = s.slice(i + 1); if (ext && b.endsWith(ext) && b !== ext) b = b.slice(0, -ext.length); return b;
  }
  function dirname(p) {
    let s = p; while (s.length > 1 && isSep(s[s.length - 1])) s = s.slice(0, -1);
    let i = s.length - 1; while (i >= 0 && !isSep(s[i])) i--;
    if (i < 0) return '.'; const d = s.slice(0, i); return d === '' ? s[0] : (win && /^[a-zA-Z]:$/.test(d) ? d + sep : d);
  }
  function extname(p) { const b = basename(p); const i = b.lastIndexOf('.'); return i <= 0 ? '' : b.slice(i); }
  function relative(from, to) {
    const f = resolve(from).split(sep).filter(Boolean), t = resolve(to).split(sep).filter(Boolean);
    let i = 0; while (i < f.length && i < t.length && (win ? f[i].toLowerCase() === t[i].toLowerCase() : f[i] === t[i])) i++;
    return [...Array(f.length - i).fill('..'), ...t.slice(i)].join(sep);
  }
  function parse(p) { const b = basename(p), e = extname(p); return { root: root(p), dir: dirname(p), base: b, ext: e, name: e ? b.slice(0, -e.length) : b }; }
  const api = { sep, delimiter: win ? ';' : ':', normalize, join, resolve, basename, dirname, extname, relative, isAbsolute, parse,
    format: (o) => (o.dir ? o.dir + sep : '') + (o.base || (o.name || '') + (o.ext || '')) };
  if (!make.inner) { make.inner = true; api.posix = make(false); api.win32 = make(true); }
  return api;
})(globalThis.__fabroPlatform === 'win32');
