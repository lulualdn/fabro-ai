// Panneau de droite + navigateur de l'IA : ouvrir, lire, écrire, valider (mêmes appels que les outils navigateur.*).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(600); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const log = (m) => fabro.tauri.core.invoke('ui_shot', { name: 'log:' + String(m).slice(0, 400).replace(/\n/g, ' | ') }).catch(() => {});
  await wait(2000); document.querySelectorAll('.scrim').forEach((x) => x.remove());
  try {
    const r1 = await fabro.host('web.open', { url: 'http://127.0.0.1:8744/index.html' });
    log('open ' + r1.title + ' els=' + JSON.stringify(r1.elements));
    await shot('peek-open');
    const inp = r1.elements.find((e) => e.tag === 'input');
    const r2 = await fabro.host('web.type', { id: inp.id, text: 'chaise', submit: true });
    log('after ' + r2.url + ' :: ' + r2.text);
    await shot('peek-after');
    const r3 = await fabro.host('web.find', { text: 'chaise' }); log('find ' + JSON.stringify(r3));
  } catch (e) { log('ERR ' + e.message); }
  document.querySelector('[data-act="model-menu"]').click(); await shot('peek-menu-hides-web'); document.querySelector('.pop') && document.querySelector('.pop').remove();
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
