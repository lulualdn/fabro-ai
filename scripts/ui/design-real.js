// Vrai modèle : demande une page, attend la relecture design, ouvre l'artefact dans le panneau de droite.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(600); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const log = (m) => fabro.tauri.core.invoke('ui_shot', { name: 'log:' + String(m).slice(0, 700).replace(/\n/g, ' | ') }).catch(() => {});
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(1000); } };
  try {
    await wait(2000); document.querySelectorAll('.scrim').forEach((x) => x.remove());
    $('[data-act="model-menu"]').click(); await wait(300);
    const pick = [...document.querySelectorAll('[data-pick]')].find((b) => /1\.7B/i.test(b.textContent)); log('modèle ' + (pick && pick.dataset.pick)); pick.click(); await wait(500);
    $('#input').value = process_prompt(); $('#send').click();
    await until(() => !$('[data-act="stop"]') && document.querySelectorAll('#msgs .msg').length >= 2, 1500000); await wait(1500);
    const m = await fabro.invoke('conv:list'); const c = await fabro.invoke('conv:get', m[0].id); const last = c.messages[c.messages.length - 1];
    log('review ' + JSON.stringify(last.debug && last.debug.review) + ' design=' + (last.debug && last.debug.design) + ' arts=' + JSON.stringify(last.artifacts) + ' err=' + (last.error || ''));
    await shot('chat');
    const chip = $('[data-art-open]'); if (chip) { chip.click(); await wait(2500); $('[data-pkact="full"]') && $('[data-pkact="full"]').click(); await wait(1500); await shot('page'); }
  } catch (e) { log('ERR ' + e.message); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
  function process_prompt() { return 'Fais-moi une page de tirage aléatoire de mots pour ma classe : je colle une liste de mots, un bouton tire un mot au hasard.'; }
})();
