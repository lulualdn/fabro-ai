// Réglages : chaque page, clics rapides entre pages, « Voir plus », interrupteurs. Relève erreurs, pages bloquées.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (m) => fabro.tauri.core.invoke('ui_shot', { name: 'log:' + String(m).slice(0, 600).replace(/\n/g, ' | ') }).catch(() => {});
  const errs = []; addEventListener('error', (e) => errs.push('error ' + (e.message || e.error))); addEventListener('unhandledrejection', (e) => errs.push('reject ' + ((e.reason && e.reason.message) || e.reason)));
  await wait(2000); document.querySelectorAll('.scrim').forEach((x) => x.remove());
  window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true })); await wait(1500);
  const tabs = [...document.querySelectorAll('.set nav [data-tab]')].map((b) => b.dataset.tab);
  log('tabs ' + tabs.join(','));
  for (const t of tabs) {
    const t0 = performance.now(); document.querySelector(`.set nav [data-tab="${t}"]`).click();
    let ok = false; for (let i = 0; i < 60; i++) { await wait(100); const b = document.querySelector('#sbody'); if (b && !b.querySelector('.spin') && b.textContent.trim().length > 10) { ok = true; break; } }
    const b = document.querySelector('#sbody');
    log(`page ${t} ${ok ? 'ok' : 'BLOQUÉE'} ${Math.round(performance.now() - t0)} ms, h1=${(b.querySelector('h3,h2') || {}).textContent || '?'}`);
    // ouvre les « Voir plus »
    for (const m of [...b.querySelectorAll('[data-more]')].slice(0, 3)) { m.click(); await wait(250); }
  }
  // clics rapides : course entre pages
  for (let k = 0; k < 3; k++) for (const t of ['models', 'look', 'mcp', 'agent', 'places']) { document.querySelector(`.set nav [data-tab="${t}"]`).click(); await wait(30); }
  await wait(3000);
  const on = document.querySelector('.set nav .row.on').dataset.tab, h = (document.querySelector('#sbody h3') || {}).textContent;
  log(`course : onglet actif=${on}, page affichée=${h}`);
  // défilement conservé après un changement ?
  document.querySelector('.set nav [data-tab="look"]').click(); await wait(1200);
  const sb = document.querySelector('#sbody'); sb.scrollTop = 400; const before = sb.scrollTop;
  const cbx = sb.querySelector('input[type=checkbox][data-k]'); if (cbx) { cbx.click(); await wait(1200); }
  log(`défilement avant=${before} après=${document.querySelector('#sbody').scrollTop}`);
  if (cbx) cbx.click();
  await wait(500);
  log('ERREURS ' + (errs.length ? errs.join(' ; ') : 'aucune'));
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
