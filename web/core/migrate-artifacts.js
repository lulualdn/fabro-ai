// One-time conversion of artifacts written for the old Fabro Kit (before 0.2) into plain, self-contained HTML.
// The Kit's CSS/JS/icons are baked into each old version, so the page renders the same without the Kit at runtime.
// Runs once per account (settings.kitConverted); a version that fails keeps its content and is retried next start.
const store = require('./store');
const db = require('./store/db');

function convertOnce() {
  const s = store.getSettings();
  if (s.kitConverted) return { skipped: true };
  const legacy = require('./kitconv/legacy');
  const runtime = require('./kitconv/runtime');
  let done = 0, failed = 0;
  for (const row of db.q('SELECT id, data FROM artifacts').all()) {
    let a; try { a = JSON.parse(row.data); } catch { continue; }
    let changed = false;
    (a.versions || []).forEach((v, i) => {
      if (!legacy.isLegacy(v)) return;
      try { v.content = runtime.page(v.content, { art: a, v: i }); v.plain = true; v.fromKit = true; changed = true; done++; }
      catch (e) { failed++; console.warn('kit convert', a.id, e.message); }
    });
    if (changed) db.q('UPDATE artifacts SET data = ? WHERE id = ?').run(JSON.stringify(a), row.id);
  }
  if (!failed) store.setSettings({ kitConverted: Date.now() });
  return { done, failed };
}
module.exports = { convertOnce };
