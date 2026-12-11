// Indicateur pixelisé (chargement, écriture + tok/s) puis navigateur intégré sur un lien.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(700); };
  const $ = (s) => document.querySelector(s);
  try {
    await wait(1500);
    const all = await fabro.invoke('models:others'); const pick = all.find((m) => /qwen/i.test(m.name)) || all[0];
    $('[data-act="model-menu"]').click(); await wait(300); document.querySelector(`[data-pick="${pick.key}"]`).click(); await wait(300);
    $('#input').value = 'Écris un petit poème de 8 lignes sur la mer.'; $('#input').dispatchEvent(new Event('input')); $('#send').click();
    await wait(500); await shot('pulse-loading');
    for (let i = 0; i < 240 && !document.querySelector('#msgs .msg:not(.user) .md')?.textContent.trim(); i++) await wait(250);
    await wait(1500); await shot('pulse-writing');
    for (let i = 0; i < 240 && document.querySelector('[data-act="stop"]'); i++) await wait(250);
    await wait(800); await shot('pulse-done');
    const a = document.createElement('a'); a.href = 'https://example.com/'; a.textContent = 'Example'; document.querySelector('#msgs .md').appendChild(a); a.click();
    await wait(6000); await shot('browser');
  } catch (e) { console.error(e); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
