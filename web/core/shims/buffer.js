// Small Node Buffer on top of Uint8Array (utf8 / base64 / hex / latin1).
const te = new TextEncoder(), td = new TextDecoder();
class Buffer extends Uint8Array {
  static from(v, enc) {
    if (typeof v === 'string') {
      if (enc === 'base64' || enc === 'base64url') { const s = atob(v.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '')); const b = new Buffer(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
      if (enc === 'hex') { const b = new Buffer(v.length >> 1); for (let i = 0; i < b.length; i++) b[i] = parseInt(v.substr(i * 2, 2), 16); return b; }
      if (enc === 'latin1' || enc === 'binary') { const b = new Buffer(v.length); for (let i = 0; i < v.length; i++) b[i] = v.charCodeAt(i) & 255; return b; }
      const u = te.encode(v); return new Buffer(u.buffer, u.byteOffset, u.byteLength);
    }
    if (v instanceof ArrayBuffer) return new Buffer(v);
    if (ArrayBuffer.isView(v)) { const b = new Buffer(v.byteLength); b.set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); return b; }
    if (Array.isArray(v)) { const b = new Buffer(v.length); b.set(v); return b; }
    throw new TypeError('Buffer.from: unsupported input');
  }
  static alloc(n, fill = 0) { const b = new Buffer(n); if (fill) b.fill(fill); return b; }
  static isBuffer(x) { return x instanceof Buffer; }
  static byteLength(s) { return typeof s === 'string' ? te.encode(s).length : s.byteLength; }
  static concat(list, total) { total = total ?? list.reduce((n, b) => n + b.length, 0); const out = new Buffer(total); let o = 0; for (const b of list) { out.set(b.subarray(0, Math.min(b.length, total - o)), o); o += b.length; if (o >= total) break; } return out; }
  toString(enc = 'utf8', start = 0, end = this.length) {
    const u = this.subarray(start, end);
    if (enc === 'base64') { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
    if (enc === 'hex') return Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
    if (enc === 'latin1' || enc === 'binary') { let s = ''; for (const x of u) s += String.fromCharCode(x); return s; }
    return td.decode(u);
  }
  slice(a, b) { const s = this.subarray(a, b); return new Buffer(s.buffer, s.byteOffset, s.byteLength); }
  equals(o) { if (o.length !== this.length) return false; for (let i = 0; i < o.length; i++) if (o[i] !== this[i]) return false; return true; }
  toJSON() { return { type: 'Buffer', data: Array.from(this) }; }
  readUInt32LE(o) { return new DataView(this.buffer, this.byteOffset).getUint32(o, true); }
}
module.exports = { Buffer };
