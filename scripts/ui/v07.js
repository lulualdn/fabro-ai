// 0.7 : emplacements, connecteurs, compte Fabro, mod API, accueil, artefact MyCahier dans un chat.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(500); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(500); } };
  const log = (t) => { let p = $('#tlog'); if (!p) { p = document.createElement('pre'); p.id = 'tlog'; p.style.cssText = 'position:fixed;bottom:0;left:0;right:0;max-height:160px;overflow:auto;background:#fff;color:#a00;z-index:99;font-size:11px;margin:0'; document.body.appendChild(p); } p.textContent += t + '\n'; };
  const step = async (name, f) => { try { await f(); } catch (e) { log(name + ' : ' + (e.stack || e)); await shot('error-' + name); } };
  await wait(1500); document.querySelectorAll('.scrim').forEach((x) => x.remove());

  await step('onboarding', async () => {
    const p = window.FabroOnboarding.before({ S: window.FabroUI.state(), icon: () => '', applyTheme: () => {} });
    await wait(300); $('#ob-name').value = 'Lulu'; await shot('onboarding-1'); document.querySelector('.ob [data-next]').click(); await p;
    localStorage.removeItem('fabro.tour'); window.FabroOnboarding.tour({ icon: (n) => (window.ICON_DATA && '') || '' }); await shot('onboarding-tour'); document.querySelector('.ob [data-skip]').click();
  });

  await step('places', async () => {
    window.FabroSettings.open('places'); window.FabroUI.go('settings'); await until(() => $('[data-pl="lib-add"]'), 15000);
    const more = $('#sbody [data-more]'); if (more) more.click(); await wait(600); await shot('places');
  });

  await step('connectors', async () => {
    window.FabroSettings.open('connectors'); window.FabroSettings.refresh(); await until(() => $('[data-cn-on="rss"]'), 10000);
    await shot('connectors');
    const on = $('[data-cn-on="rss"]'); on.checked = true; on.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => $('[data-cn-f="feeds"]'), 10000);
    $('[data-cn-f="feeds"]').value = 'https://www.lemonde.fr/rss/une.xml';
    $('[data-cn="save"]').click(); await until(() => $('.cn-out'), 30000); await shot('connector-rss');
  });

  await step('account', async () => {
    window.FabroSettings.open('account'); window.FabroSettings.refresh(); await until(() => $('[data-cloud="signup"]'), 10000); await shot('account');
    $('[data-cloud="signup"]').click(); await wait(400);
    const f = $('.cl-form'); f.querySelector('[name=name]').value = 'Lulu'; f.querySelector('[name=email]').value = 'test@exemple.fr'; f.querySelector('[name=password]').value = 'motdepasse';
    f.querySelector('.btn.pri').click(); await until(() => !$('.cl-err').hidden || !$('.cl-form'), 30000); await shot('account-signup');
    document.querySelectorAll('.scrim').forEach((x) => x.remove());
  });

  await step('mod', async () => {
    const js = `fabro.mod.panel({ id: 'minuteur', title: 'Minuteur', icon: 'clock', render(el) { el.innerHTML = '<h3>Minuteur</h3><p>Un panneau ajouté par un mod.</p>'; } });
      fabro.mod.command('majuscules', { description: 'Met le texte en majuscules', run(a, api) { api.insert(a.toUpperCase()); } });`;
    await fabro.invoke('ext:import', 'mods', { name: 'minuteur.js', text: js }); await fabro.invoke('mods:toggle', 'minuteur', true);
    await window.FabroMods.apply(); await wait(500);
    $('[data-go="mod:minuteur"]').click(); await wait(500);
    window.FabroUI.go('home'); await wait(500);
    $('#input').value = '/majuscules bonjour fabro'; $('#input').dispatchEvent(new Event('input')); $('#send').click(); await wait(400);
    await shot('mod-command');
    $('[data-go="mod:minuteur"]').click(); await wait(500); await shot('mod-panel');
    window.FabroUI.go('home'); await wait(500);
  });

  await step('artifact', async () => {
    const all = await fabro.invoke('models:others'); const pick = all.find((m) => /qwen3-1/i.test(m.name)) || all[0];
    if (!pick) throw new Error('pas de modèle de test');
    $('[data-act="model-menu"]').click(); await wait(300); document.querySelector(`[data-pick="${pick.key}"]`).click(); await wait(300);
    $('#input').value = 'Fais-moi une fiche de révision courte sur les volcans, en document.'; $('#input').dispatchEvent(new Event('input')); $('#send').click();
    await until(() => !document.querySelector('[data-act="stop"]') && $('#msgs .msg:not(.user) .md') && $('#msgs .msg:not(.user) .md').textContent.trim(), 400000);
    await wait(2000); await shot('artifact-chat');
    const chip = $('[data-art-open]'); if (!chip) throw new Error('pas de carte artefact : ' + $('#msgs .msg:not(.user) .md').textContent.slice(0, 300));
    chip.click(); await until(() => $('.art-over iframe'), 10000); await wait(1500); await shot('artifact-open');
  });
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
