(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (m) => fabro.tauri.core.invoke('ui_shot', { name: 'log:' + String(m).slice(0, 600).replace(/\n/g, ' | ') }).catch(() => {});
  await wait(2000); document.querySelectorAll('.scrim').forEach((x) => x.remove());
  window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true })); await wait(1500);
  const scroller = () => { let e = document.querySelector('#sbody'); while (e && e.scrollHeight <= e.clientHeight + 2) e = e.parentElement; return e; };
  for (const t of ['look', 'agent', 'models', 'api', 'tasks']) {
    document.querySelector(`.set nav [data-tab="${t}"]`).click(); await wait(1200);
    const more = document.querySelector('#sbody [data-more]'); if (more) { more.click(); await wait(500); }
    const sc = scroller(); if (!sc) { log(t + ' : pas de défilement'); continue; }
    sc.scrollTop = 300; const b = sc.scrollTop;
    const inputs = [...document.querySelectorAll('#sbody [data-k]')];
    const x = inputs.find((i) => i.type === 'checkbox') || inputs.find((i) => i.tagName === 'SELECT');
    const desc = x ? x.dataset.k : 'aucun';
    if (x) { if (x.type === 'checkbox') x.click(); else { x.selectedIndex = (x.selectedIndex + 1) % x.options.length; x.dispatchEvent(new Event('change', { bubbles: true })); } await wait(1500); }
    const sc2 = scroller(); const openMore = !!document.querySelector('#sbody .adv.open, #sbody [data-more].on, #sbody details[open]');
    log(`${t} : scroller=${sc.id || sc.className} défilement ${b}→${sc2 ? sc2.scrollTop : '?'} ; réglage ${desc} ; voir-plus resté ouvert=${openMore} ; même noeud=${sc === sc2}`);
    if (x && x.type === 'checkbox') { const y = document.querySelector(`#sbody [data-k="${desc}"]`); y && y.click(); await wait(600); }
  }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
