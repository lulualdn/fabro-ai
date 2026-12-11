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

// File descriptors for header reads (gguf.js): { path, pos }.
const fds = new Map(); let nextFd = 100;
function readAt(p, off, len) { return unb64(call('readAt', { path: p, offset: off, length: len })); }
function statfs(v) { return { bavail: v.bavail, bfree: v.bavail, blocks: v.blocks, bsize: v.bsize, type: v.kind }; }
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
  openSync: (p) => { const fd = nextFd++; fds.set(fd, { path: s(p), pos: 0 }); call('stat', { path: s(p) }); return fd; },
  readSync: (fd, buf, off = 0, len = buf.length - off, pos = null) => {
    const f = fds.get(fd); if (!f) throw new Error('EBADF');
    const at = pos == null ? f.pos : Number(pos);
    const u = readAt(f.path, at, len); buf.set(u, off); if (pos == null) f.pos = at + u.length; return u.length;
  },
  closeSync: (fd) => { fds.delete(fd); },
  realpathSync: (p) => call('realpath', { path: s(p) }),
  statfsSync: (p) => statfs(call('statfs', { path: s(p) })),
  chmodSync: () => {},
  createReadStream: (p, o = {}) => {
    // Minimal readable: 'data' / 'end' / 'error' events, 4 MB chunks, read asynchronously.
    const EventEmitter = require('events'); const st = new EventEmitter();
    (async () => {
      try {
        const size = (await acall('stat', { path: s(p) })).size; let at = o.start || 0; const end = o.end != null ? o.end + 1 : size;
        while (at < end) { const n = Math.min(4 << 20, end - at); const u = unb64(await acall('readAt', { path: s(p), offset: at, length: n })); if (!u.length) break; st.emit('data', Buf().from(u)); at += u.length; }
        st.emit('end'); st.emit('close');
      } catch (e) { st.emit('error', e); }
    })();
    st.pipe = () => { throw new Error('pipe not available in the worker'); };
    return st;
  },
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
    realpath: async (p) => acall('realpath', { path: s(p) }),
    rmdir: async (p) => { await acall('rm', { path: s(p) }); },
    chmod: async () => {},
    statfs: async (p) => statfs(await acall('statfs', { path: s(p) })),
    open: async (p) => ({
      read: async (buf, off, len, pos) => { const u = unb64(await acall('readAt', { path: s(p), offset: Number(pos) || 0, length: len })); buf.set(u, off); return { bytesRead: u.length, buffer: buf }; },
      close: async () => {},
    }),
    access: async (p) => { if (!(await acall('exists', { path: s(p) }))) { const e = new Error('ENOENT: ' + p); e.code = 'ENOENT'; throw e; } },
  },
  constants: { F_OK: 0, R_OK: 4, W_OK: 2 },
};
fs.readFile = (p, o, cb) => { if (typeof o === 'function') { cb = o; o = null; } fs.promises.readFile(p, o).then((v) => cb(null, v), cb); };
module.exports = fs;
