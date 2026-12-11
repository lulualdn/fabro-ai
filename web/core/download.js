// Resumable download (0.3: done by the Rust host, src-tauri/src/download.rs). Same API as 0.2's download.js.
// In plain Node (tests) the 0.2 implementation is used.
if (typeof self === 'undefined' || !self.host) { module.exports = require('./download-node'); } else {
  async function downloadFile(url, dest, { onProgress, signal, headers = {}, limit, sha256 } = {}) {
    const cap = () => (typeof limit === 'function' ? limit() : limit) || 0;
    const { id } = await self.host.call('dl.start', { url, dest, headers, sha256, limitBps: cap() });
    if (signal) signal.addEventListener('abort', () => self.host.call('dl.cancel', { id }).catch(() => {}), { once: true });
    let lastCap = cap();
    for (;;) {
      await new Promise((r) => setTimeout(r, 250));
      const s = await self.host.call('dl.status', { id });
      if (onProgress) onProgress(s.received, s.total);
      if (cap() !== lastCap) { lastCap = cap(); self.host.call('dl.limit', { id, limitBps: lastCap }).catch(() => {}); }
      if (s.done) { if (s.error) { const e = new Error(s.error); if (/^ABORTED/.test(s.error)) e.name = 'AbortError'; throw e; } return dest; }
    }
  }
  module.exports = { downloadFile };
}
