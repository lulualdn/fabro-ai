// `node:sqlite` DatabaseSync over host.db.* so the ported db.js keeps its SQL. Blobs travel as {$b64}.
const call = (op, a) => self.host.callSync('db.' + op, a);
const unb64 = (str) => { const b = atob(str); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const b64 = (u8) => { let x = ''; for (let i = 0; i < u8.length; i += 0x8000) x += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(x); };
const out = (v) => (v && typeof v === 'object' && v.$b64 !== undefined ? unb64(v.$b64) : v);
const row = (r) => { if (!r) return undefined; for (const k in r) r[k] = out(r[k]); return r; };
const inp = (v) => (v instanceof Uint8Array || (v && v.buffer instanceof ArrayBuffer) ? { $b64: b64(new Uint8Array(v.buffer || v, v.byteOffset || 0, v.byteLength)) } : typeof v === 'bigint' ? Number(v) : v);
const params = (a) => (a.length === 1 && a[0] && typeof a[0] === 'object' && !(a[0] instanceof Uint8Array) ? Object.fromEntries(Object.entries(a[0]).map(([k, v]) => [k, inp(v)])) : a.map(inp));
class StatementSync {
  constructor(file, sql) { this.file = file; this.sql = sql; }
  run(...a) { return call('run', { file: this.file, sql: this.sql, params: params(a) }); }
  get(...a) { return row(call('get', { file: this.file, sql: this.sql, params: params(a) }) || undefined); }
  all(...a) { return call('all', { file: this.file, sql: this.sql, params: params(a) }).map(row); }
}
class DatabaseSync {
  constructor(file) { this.file = String(file); call('open', { file: this.file }); }
  exec(sql) { call('exec', { file: this.file, sql }); }
  prepare(sql) { return new StatementSync(this.file, sql); }
  close() { call('close', { file: this.file }); }
}
module.exports = { DatabaseSync, StatementSync };
