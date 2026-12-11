// 0.8 : choix du dossier au téléchargement, moteurs optimisés (ik_llama.cpp depuis un manifeste local),
// Turbo (modèle brouillon) et ik_llama.cpp sur un modèle LM Studio, actions au survol des messages.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(400); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms = 120000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(500); } };
  const log = (t) => { const p = document.createElement('pre'); p.className = 'tlog'; p.style.cssText = 'position:fixed;top:0;right:0;max-width:640px;max-height:300px;overflow:auto;background:#fff;color:#060;z-index:999;font-size:10px;white-space:pre-wrap'; p.textContent = t; document.body.appendChild(p); };
  try {
    await wait(1500);
    document.querySelectorAll('.fr, .dlg').forEach((x) => x.remove());
    // 1. Où télécharger
    const w = window.FabroWhere.library(2.5); await wait(700); await shot('where'); document.querySelector('[data-wh="cancel"]').click(); await w;
    // 2. Moteurs
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true, bubbles: true })); await wait(800);
    $('[data-tab="models"]').click(); await until(() => $('[data-xe="ik-install"]'), 20000);
    $('[data-xe="ik-install"]').closest('.group').scrollIntoView(); await shot('engines');
    $('[data-xe="ik-install"]').click();
    await until(() => $('[data-xe="ik-remove"]'), 120000);
    $('[data-xe="ik-remove"]').closest('.group').scrollIntoView(); await shot('ik-installed');
    // 3. Régler un modèle LM Studio : moteur ik + Turbo
    const others = await fabro.invoke('models:others', true);
    const big = others.find((m) => /Qwen3-1\.7B/i.test(m.name)); if (!big) throw new Error('no Qwen3 1.7B: ' + others.map((m) => m.name).join(', '));
    const card = document.querySelector(`[data-mkey="${CSS.escape(big.key)}"] .cfg`); card.scrollIntoView(); card.click();
    await until(() => $('[data-drafts][data-done] select') || /Aucun petit/.test(($('[data-drafts]') || {}).textContent || ''), 30000);
    const eng = document.querySelector(`[data-k="modelCfg.${big.key}.engine"]`); eng.value = 'ik'; eng.dispatchEvent(new Event('change', { bubbles: true }));
    const dr = $('[data-drafts] select'); if (dr) { dr.selectedIndex = 1; dr.dispatchEvent(new Event('change', { bubbles: true })); }
    await wait(600); $('[data-drafts]').scrollIntoView({ block: 'center' }); await shot('turbo');
    // 4. Chat avec ce modèle (ik + brouillon)
    await fabro.invoke('settings:set', { lastModel: big.key }).catch(() => {});
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(400);
    $('[data-act="new"]') && $('[data-act="new"]').click(); await wait(600);
    $('[data-act="model-menu"]').click(); await wait(300);
    document.querySelector(`[data-pick="${CSS.escape(big.key)}"]`).click(); await wait(300);
    $('#input').value = 'Écris une phrase courte sur les chats. /no_think'; $('#send').click();
    await until(() => !document.querySelector('[data-act="stop"]') && document.querySelectorAll('#msgs .msg:not(.user) .md').length && document.querySelector('#msgs .msg:not(.user) .md').textContent.trim().length > 5, 240000); await wait(800);
    const lg = await fabro.host('engine.logs', {}).catch((e) => String(e));
    log((Array.isArray(lg) ? lg : String(lg || '')).toString().split(/,|\n/).filter((l) => /draft|-md|server is listening|ik-|build/i.test(l)).slice(-12).join('\n'));
    await shot('chat-ik');
    // 5. Actions au survol
    const um = document.querySelector('#msgs .msg.user'); um.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await shot('hover');
    document.querySelectorAll('.tlog').forEach((x) => x.remove());
  } catch (e) { const p = document.createElement('pre'); p.style.cssText = 'position:fixed;bottom:0;left:0;background:#fff;color:red;z-index:99'; p.textContent = String(e.stack || e); document.body.appendChild(p); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
