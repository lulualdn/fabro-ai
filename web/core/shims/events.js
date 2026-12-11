class EventEmitter {
  constructor() { this._ev = new Map(); }
  on(n, f) { (this._ev.get(n) || this._ev.set(n, []).get(n)).push(f); return this; }
  addListener(n, f) { return this.on(n, f); }
  once(n, f) { const w = (...a) => { this.off(n, w); f(...a); }; w.f = f; return this.on(n, w); }
  off(n, f) { const l = this._ev.get(n); if (l) this._ev.set(n, l.filter((x) => x !== f && x.f !== f)); return this; }
  removeListener(n, f) { return this.off(n, f); }
  removeAllListeners(n) { if (n) this._ev.delete(n); else this._ev.clear(); return this; }
  emit(n, ...a) { const l = this._ev.get(n); if (!l || !l.length) { if (n === 'error') throw a[0]; return false; } for (const f of [...l]) f(...a); return true; }
  listenerCount(n) { return (this._ev.get(n) || []).length; }
  setMaxListeners() { return this; }
}
module.exports = EventEmitter; module.exports.EventEmitter = EventEmitter;
