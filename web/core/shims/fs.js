// `fs` over host.fs.* (sync calls via sync XHR, async via fetch). Only what the ported modules use.
const call = (op, a) => self.host.callSync('fs.' + op, a);
const acall = (op, a) => self.host.call('fs.' + op, a);
const s = (p) => String(p);
const enc = (o) => (typeof o === 'string' ? o : o && o.encoding);
const toBytes = (data) => (typeof data === 'string' ? null : data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data));
const b64 = (u8) => { let x = ''; for (let i = 0; i < u8.length; i += 0x8000) x += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(x); };
const unb64 = (str) => { const b = atob(str); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const Buf = () => globalThis.Buffer;
function wr(p, data) { const u = toBytes(data); return u ? { path: s(p), data: b64(u), enc: 'base64' } : { path: s(p), data }; }
function rd(v, o) { const e = enc(o); return e ? v : Buf().from(unb64(v)); }
function stat(v) { return { size: v.size, mtimeMs: v.mtimeMs, birthtimeMs: v.birthtimeMs, mtime: new Date(v.mtimeMs), isDirectory: () => v.dir, isFile: () => v.file }; }
function dirents(list, o) { return o && o.withFileTypes ? list.map((d) => ({ name: d.name, isDirectory: () => d.dir, isFile: () => !d.dir })) : list.map((d) => d.name); }

const fs = {
  existsSync: (p) => call('exists', { path: s(p) }),
  readFileSync: (p, o) => rd(call('read', { path: s(p), enc: enc(o) ? 'utf8' : 'base64' }), o),
  writeFileSync: (p, d) => { call('write', wr(p, d)); },
  appendFileSync: (p, d) => { call('append', wr(p, d)); },
  mkdirSync: (p) => { call('mkdir', { path: s(p) }); },
  readdirSync: (p, o) => dirents(call('list', { path: s(p) }), o),
  statSync: (p) => stat(call('stat', { path: s(p) })),
  rmSync: (p, o = {}) => { call('rm', { path: s(p), recursive: !!o.recursive, force: !!o.force }); },
  unlinkSync: (p) => { call('rm', { path: s(p) }); },
  renameSync: (a, b) => { call('rename', { from: s(a), to: s(b) }); },
  copyFileSync: (a, b) => { call('copy', { from: s(a), to: s(b) }); },
  promises: {
    readFile: async (p, o) => rd(await acall('read', { path: s(p), enc: enc(o) ? 'utf8' : 'base64' }), o),
    writeFile: async (p, d) => { await acall('write', wr(p, d)); },
    appendFile: async (p, d) => { await acall('append', wr(p, d)); },
    mkdir: async (p) => { await acall('mkdir', { path: s(p) }); },
    readdir: async (p, o) => dirents(await acall('list', { path: s(p) }), o),
    stat: async (p) => stat(await acall('stat', { path: s(p) })),
    rm: async (p, o = {}) => { await acall('rm', { path: s(p), recursive: !!o.recursive, force: !!o.force }); },
    unlink: async (p) => { await acall('rm', { path: s(p) }); },
    rename: async (a, b) => { await acall('rename', { from: s(a), to: s(b) }); },
    copyFile: async (a, b) => { await acall('copy', { from: s(a), to: s(b) }); },
    access: async (p) => { if (!(await acall('exists', { path: s(p) }))) { const e = new Error('ENOENT: ' + p); e.code = 'ENOENT'; throw e; } },
  },
  constants: { F_OK: 0, R_OK: 4, W_OK: 2 },
};
fs.readFile = (p, o, cb) => { if (typeof o === 'function') { cb = o; o = null; } fs.promises.readFile(p, o).then((v) => cb(null, v), cb); };
module.exports = fs;
