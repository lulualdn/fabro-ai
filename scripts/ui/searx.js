// SearXNG local : installation automatique depuis Réglages › Agent, puis démarrage.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(400); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(500); } };
  const log = (t) => { let p = $('#tlog'); if (!p) { p = document.createElement('pre'); p.id = 'tlog'; p.style.cssText = 'position:fixed;bottom:0;left:0;right:0;max-height:200px;overflow:auto;background:#fff;color:#a00;z-index:99;font-size:11px;margin:0'; document.body.appendChild(p); } p.textContent += t + '\n'; };
  try {
    await wait(1500); document.querySelectorAll('.fr, .dlg').forEach((x) => x.remove());
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true, bubbles: true })); await wait(800);
    $('[data-tab="agent"]').click(); await until(() => $('[data-x="sx-go"]'), 20000); await shot('searx-before');
    $('[data-x="sx-go"]').click(); await wait(6000); await shot('searx-installing');
    await until(() => !$('[data-x="sx-go"]') || /Relancer/.test($('[data-x="sx-go"]').textContent) && !$('[data-x="sx-go"]').disabled, 900000);
    await shot('searx-ready');
    const st = await fabro.invoke('searx:status'); log('status ' + JSON.stringify(st));
    await wait(20000);
  } catch (e) { log(String(e.stack || e)); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
