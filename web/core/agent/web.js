// Web tools for Chat and Agent modes: search (local SearXNG when it runs, else DuckDuckGo) and a reader that always
// gets the whole page. Requests go through the Rust host (no CORS in the worker).
const store = require('../store');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';

async function http(url, { method = 'GET', headers = {}, body, timeoutMs = 15000, maxBytes = 4 << 20 } = {}) {
  const r = await self.host.call('http.request', { url, method, headers: { 'User-Agent': UA, 'Accept-Language': 'fr,en;q=0.8', ...headers }, body, timeoutMs, maxBytes });
  return { status: r.status, headers: r.headers || {}, text: r.body || '' };
}

// ───────────────────────────── HTML → text ─────────────────────────────
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ecirc: 'ê', ocirc: 'ô', ucirc: 'û', icirc: 'î', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»' };
const decode = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
function htmlToText(html) {
  let h = String(html);
  const title = decode((h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
  const main = h.match(/<(article|main)[^>]*>([\s\S]*?)<\/\1>/i);
  if (main && main[2].length > 600) h = main[2];
  h = h.replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe|template)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(h[1-6])[^>]*>/gi, '\n\n## ').replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ').replace(/<(br|\/p|\/div|\/tr|\/section|\/article)[^>]*>/gi, '\n')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (m, href, txt) => { const t = txt.replace(/<[^>]+>/g, '').trim(); return /^https?:/.test(href) && t && t.length < 80 ? `${t} (${href})` : t; })
    .replace(/<[^>]+>/g, ' ');
  const text = decode(h).replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, text };
}


async function duckduckgo(query, n) {
  const r = await http('https://html.duckduckgo.com/html/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ q: query, kl: '' }).toString() });
  if (r.status !== 200) throw new Error(`DuckDuckGo HTTP ${r.status}`);
  const out = [];
  for (const b of r.text.split(/<div class="result results_links/).slice(1)) {
    const a = b.match(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    let url = decode(a[1]);
    const u = url.match(/[?&]uddg=([^&]+)/); if (u) url = decodeURIComponent(u[1]);
    if (/duckduckgo\.com\/y\.js/.test(url)) continue;
    const sn = b.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/);
    out.push({ title: decode(a[2].replace(/<[^>]+>/g, '')).trim(), url, snippet: sn ? decode(sn[1].replace(/<[^>]+>/g, '')).trim() : '' });
    if (out.length >= n) break;
  }
  return out;
}
// SearXNG JSON API (local instance on a private port, or one the user set in Avancé).
async function searxng(base, query, n, o) {
  const u = new URL(base.replace(/\/$/, '') + '/search');
  u.searchParams.set('q', query); u.searchParams.set('format', 'json');
  if (o.lang) u.searchParams.set('language', o.lang);
  if (o.time) u.searchParams.set('time_range', o.time);
  if (o.category) u.searchParams.set('categories', o.category);
  if (o.page) u.searchParams.set('pageno', String(o.page));
  const r = await http(u.toString(), { headers: { Accept: 'application/json' } });
  if (r.status !== 200) throw new Error(`SearXNG HTTP ${r.status}`);
  const j = JSON.parse(r.text);
  return (j.results || []).slice(0, n).map((x) => ({ title: x.title, url: x.url, snippet: x.content || '' }));
}

async function search(query, o = {}) {
  const s = store.getSettings().search || {};
  const n = Math.max(1, Math.min(50, o.count || +s.count || 20));
  if (s.lang && s.lang !== 'all' && !o.language) o = { ...o, language: s.lang };
  if (!self.searxngPort && s.engine !== 'duckduckgo' && !s.searxngUrl) require('../searx').ensure().catch(() => {});
  const base = s.engine === 'duckduckgo' ? null : s.searxngUrl || (self.searxngPort ? `http://127.0.0.1:${self.searxngPort}` : null);
  if (base) { try { return { engine: 'searxng', results: await searxng(base, query, n, o) }; } catch (e) { console.warn('searxng', e.message); } }
  return { engine: 'duckduckgo', results: await duckduckgo(query, n) };
}

// Whole page, as text (never just the snippet). Long pages are cut at `max` characters.
async function read(url, max = 24000) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Adresse invalide');
  const r = await http(url, { headers: { Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,text/plain;q=0.8' } });
  if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
  const ct = String(r.headers['content-type'] || '');
  if (/json/.test(ct)) return { url, title: url, text: r.text.slice(0, max) };
  if (/pdf|image|octet/.test(ct)) throw new Error('Pas une page web lisible');
  const { title, text } = /html/.test(ct) || /<html/i.test(r.text) ? htmlToText(r.text) : { title: url, text: r.text };
  return { url, title: title || url, text: text.slice(0, max), cut: text.length > max };
}

module.exports = { search, read, htmlToText, http };
