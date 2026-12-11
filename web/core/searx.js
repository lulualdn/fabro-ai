// Local SearXNG: installed by Fabro in the background (embedded Python, private port), started when the
// search engine is « Auto » or « SearXNG ». Until it is ready, search falls back to DuckDuckGo.
const store = require('./store');

let job = null;
const cfg = () => store.getSettings().search || {};
const wanted = () => { const s = cfg(); return s.engine !== 'duckduckgo' && !s.searxngUrl; };
const opts = () => { const s = cfg(), x = s.searxng || {}; return { lang: s.lang && s.lang !== 'all' ? s.lang : 'auto', safe: x.safe || 0, timeout: x.timeout || 3, off: x.off || [] }; };
const tell = (d) => { try { self.ui('searx', d); } catch {} };

async function status() { return self.host.call('searx.status', {}); }

async function install() {
  const t = setInterval(async () => { const s = await status().catch(() => null); if (s && s.state) tell(s.state); }, 600);
  try { return await self.host.call('searx.install', {}); } finally { clearInterval(t); tell(await status().catch(() => ({}))); }
}

async function start() {
  const r = await self.host.call('searx.start', opts());
  self.searxngPort = r.port; tell({ status: 'running', port: r.port });
  return r.port;
}

// Install if needed (once, when allowed), then start. Never throws: search keeps DuckDuckGo meanwhile.
function ensure({ force = false } = {}) {
  if (!force && !wanted()) return Promise.resolve(null);
  if (job) return job;
  job = (async () => {
    try {
      const s = await status();
      if (s.port) { self.searxngPort = s.port; return s.port; }
      if (!s.installed) { if (!force && cfg().autoInstall === false) return null; await install(); }
      return await start();
    } catch (e) { console.warn('searxng', e.message); tell({ status: 'error', error: e.message }); return null; } finally { job = null; }
  })();
  return job;
}

async function restart() { await self.host.call('searx.stop', {}).catch(() => {}); self.searxngPort = null; return ensure({ force: true }); }

module.exports = { status, install, start, ensure, restart };
