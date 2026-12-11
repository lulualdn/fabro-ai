// Projets : créer un projet, consignes, un chat dedans, résumé.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(400); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(500); } };
  const log = (t) => { let p = $('#tlog'); if (!p) { p = document.createElement('pre'); p.id = 'tlog'; p.style.cssText = 'position:fixed;bottom:0;left:0;right:0;max-height:160px;overflow:auto;background:#fff;color:#a00;z-index:99;font-size:11px;margin:0'; document.body.appendChild(p); } p.textContent += t + '\n'; };
  try {
    await wait(1500); document.querySelectorAll('.fr, .dlg').forEach((x) => x.remove());
    $('[data-go="projects"]').click(); await wait(600);
    $('[data-pj="new"]').click(); await wait(300); $('#pj-new').value = 'Voyage au Japon'; $('[data-yes]').click();
    await until(() => $('#pj-instr'), 10000);
    $('#pj-instr').value = 'Budget serré, voyage en avril, deux personnes. Réponds en listes courtes.'; $('#pj-instr').dispatchEvent(new Event('change')); await wait(500);
    await shot('project-page');
    const all = await fabro.invoke('models:others'); const pick = all.find((m) => /qwen3-1/i.test(m.name)) || all[0];
    $('[data-pj="chat"]').click(); await wait(500);
    $('[data-act="model-menu"]').click(); await wait(300); document.querySelector(`[data-pick="${pick.key}"]`).click(); await wait(300);
    await shot('project-home');
    $('#input').value = 'Quelles villes visiter en 7 jours ?'; $('#input').dispatchEvent(new Event('input')); $('#send').click();
    await until(() => !document.querySelector('[data-act="stop"]') && $('#msgs .msg:not(.user) .md') && $('#msgs .msg:not(.user) .md').textContent.trim(), 300000);
    await wait(1500); await shot('project-chat');
    // summary written in the background after the chat
    await wait(60000);
    $('[data-go="projects"]').click(); await wait(500); const o = document.querySelector('[data-pj-open]'); if (o) o.click();
    await until(() => $('.pj-sum'), 10000); await wait(800); await shot('project-summary');
  } catch (e) { log(String(e.stack || e)); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
