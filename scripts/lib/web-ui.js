// Opens web/ in Chromium with scripts/lib/fake-core.js in place of boot.js. Used by the ui-*.js checks.
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..', 'web');
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };
let browser = null;
async function open({ theme = 'light', fake = {}, width = 1280, height = 820, scale = 1, storage = {}, ua, mac } = {}) {
  browser = browser || await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: theme, userAgent: ua, locale: 'fr-FR' });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e).split('\n').slice(0, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const presets = fs.readFileSync(path.join(ROOT, 'presets', 'fabro-models.json'), 'utf8');
  await page.route('http://fabro.test/**', (r) => {
    const u = decodeURIComponent(new URL(r.request().url()).pathname); if (u === '/boot.js') return r.fulfill({ contentType: TYPE['.js'], body: `window.__PRESETS=${presets};window.__FAKE=${JSON.stringify(fake)};` + fs.readFileSync(path.join(__dirname, 'fake-core.js'), 'utf8') });
    const f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ contentType: TYPE[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  await page.addInitScript(([s, m]) => { for (const k in s) if (localStorage.getItem(k) === null) localStorage.setItem(k, s[k]); if (m) Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }); }, [{ 'fabro.theme': theme, ...storage }, mac]);
  await page.goto('http://fabro.test/'); await page.waitForSelector('.win .composer', { timeout: 15000 });
  return { page, errors, close: () => ctx.close() };
}
module.exports = { open, done: async () => { if (browser) await browser.close(); } };
