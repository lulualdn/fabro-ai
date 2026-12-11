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
  slice(a, b) { const s = super.subarray(a, b); return new Buffer(s.buffer, s.byteOffset, s.byteLength); }
  subarray(a, b) { const s = super.subarray(a, b); return new Buffer(s.buffer, s.byteOffset, s.byteLength); }
  equals(o) { if (o.length !== this.length) return false; for (let i = 0; i < o.length; i++) if (o[i] !== this[i]) return false; return true; }
  toJSON() { return { type: 'Buffer', data: Array.from(this) }; }
  _dv() { return new DataView(this.buffer, this.byteOffset, this.byteLength); }
  readUInt8(o = 0) { return this[o]; } readInt8(o = 0) { return this._dv().getInt8(o); }
  readUInt16LE(o = 0) { return this._dv().getUint16(o, true); } readInt16LE(o = 0) { return this._dv().getInt16(o, true); }
  readUInt32LE(o = 0) { return this._dv().getUint32(o, true); } readInt32LE(o = 0) { return this._dv().getInt32(o, true); }
  readUInt32BE(o = 0) { return this._dv().getUint32(o, false); } readUInt16BE(o = 0) { return this._dv().getUint16(o, false); }
  readFloatLE(o = 0) { return this._dv().getFloat32(o, true); } readDoubleLE(o = 0) { return this._dv().getFloat64(o, true); }
  readBigUInt64LE(o = 0) { return this._dv().getBigUint64(o, true); } readBigInt64LE(o = 0) { return this._dv().getBigInt64(o, true); }
  writeUInt32LE(v, o = 0) { this._dv().setUint32(o, v, true); return o + 4; } writeUInt16LE(v, o = 0) { this._dv().setUint16(o, v, true); return o + 2; }
  writeUInt8(v, o = 0) { this[o] = v; return o + 1; } writeFloatLE(v, o = 0) { this._dv().setFloat32(o, v, true); return o + 4; }
  indexOf(x, from = 0) { if (typeof x === 'number') return super.indexOf(x, from); const n = typeof x === 'string' ? Buffer.from(x) : x; outer: for (let i = from; i <= this.length - n.length; i++) { for (let j = 0; j < n.length; j++) if (this[i + j] !== n[j]) continue outer; return i; } return -1; }
  includes(x, from) { return this.indexOf(x, from) !== -1; }
  write(str, off = 0) { const u = te.encode(str); this.set(u.subarray(0, this.length - off), off); return Math.min(u.length, this.length - off); }
}
module.exports = { Buffer };
