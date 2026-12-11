// Moteurs : Strata (bêta) installé par Fabro, puis estimation d'un modèle.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(400); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms = 300000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(500); } };
  try {
    await wait(1500);
    document.querySelectorAll('.fr, .dlg').forEach((x) => x.remove()); document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true, bubbles: true })); await wait(800);
    $('[data-tab="models"]').click(); await until(() => $('[data-x="strata-install"]'), 20000);
    $('.strata').scrollIntoView(); await shot('strata-before');
    $('[data-x="strata-install"]').click(); await wait(400); await shot('strata-consent');
    $('[data-yes]').click();
    await until(() => $('[data-x="strata-plan"]'), 600000);
    $('.strata').scrollIntoView(); await shot('strata-installed');
    $('[data-x="strata-plan"]').click(); await until(() => /Go à télécharger|rror|Erreur/.test($('#strata-log').textContent), 180000);
    await shot('strata-plan');
  } catch (e) { const p = document.createElement('pre'); p.style.cssText = 'position:fixed;bottom:0;left:0;background:#fff;color:red;z-index:99'; p.textContent = String(e.stack || e); document.body.appendChild(p); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
