// Fabro — Réglages › Emplacements : où vont les modèles (dossier par défaut + modèle par modèle), les
// environnements (Python de SearXNG, Strata), le dossier de sortie et les dossiers contrôlés par l'IA.
// Un dossier n'est autorisé que s'il est choisi dans le sélecteur natif (pick_folder, côté Rust).
/* global fabro */
(() => {
  const pages = (window.FabroPages = window.FabroPages || {});
  const gb = (n) => (n == null ? '?' : n >= 1e9 ? (n / 2 ** 30).toFixed(1) + ' Go' : Math.max(0, Math.round(n / 2 ** 20)) + ' Mo');
  let busy = '';

  pages.places = async (C, h) => {
    const p = await h.tryInv('places:get', null);
    if (!p) return h.head('Emplacements', 'Indisponible.');
    const esc = C.esc;
    const libs = p.libraries || [];
    const libRow = (l) => `<div class="li"><span>${esc(l.name)}${l.isDefault ? ' <span class="tag">Par défaut</span>' : ''}<small class="help path">${esc(l.path)}</small><small class="help">${l.count} modèle${l.count > 1 ? 's' : ''} · ${gb(l.used)} utilisés · ${gb(l.free)} libres</small></span><span class="sp"></span>
      ${l.isDefault ? '' : `<button class="btn" data-pl="lib-default" data-id="${l.id}">Par défaut</button>`}
      ${l.builtin ? '' : `<button class="btn" data-pl="lib-remove" data-id="${l.id}" ${l.count ? 'disabled title="Déplace d\'abord ses modèles"' : ''}>Retirer</button>`}</div>`;
    const modelRow = (m) => `<div class="li"><span>${esc(m.name)}<small class="help">${gb(m.size)}</small></span><span class="sp"></span>
      ${busy === m.id ? '<span class="meta" id="pl-move">Déplacement…</span>' : `<select data-pl-move="${esc(m.id)}">${libs.map((l) => `<option value="${l.id}" ${l.id === m.library ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>`}</div>`;
    const grants = (p.grants || []).filter((g) => g.controlled);
    const gRow = (g) => `<div class="li"><span>${esc(g.label || g.path.split(/[\\/]/).pop())}<small class="help path">${esc(g.path)}</small></span><span class="sp"></span>
      <label class="mini"><input type="checkbox" data-pl-write="${esc(g.path)}" ${g.write ? 'checked' : ''}> Modification</label>
      <button class="btn" data-pl="grant-remove" data-path="${esc(g.path)}">Retirer</button></div>`;
    return h.head('Emplacements', 'Choisis où Fabro range tes modèles, ses environnements et ce que l\'IA a le droit de lire.')
      + h.group('Dossiers des modèles', `<div class="list">${libs.map(libRow).join('')}</div>
        <div class="row-b"><button class="btn" data-pl="lib-add">${h.ic('plus')}Ajouter un dossier</button><span class="meta">Les nouveaux modèles vont dans le dossier par défaut.</span></div>
        <div class="list"><label class="li sw"><span>Demander le dossier à chaque téléchargement</span><span class="sp"></span><input type="checkbox" data-k="askLibrary" ${(C.S.settings || {}).askLibrary === false ? '' : 'checked'}><i class="tg"></i></label></div>
        <p class="meta">Les moteurs (ik_llama.cpp, ExLlamaV3, Strata) se déplacent dans Modèles › Moteurs.</p>`)
      + h.group('Modèle par modèle', (p.models || []).length ? `<div class="list">${p.models.map(modelRow).join('')}</div>` : '<p class="meta">Aucun modèle téléchargé par Fabro.</p>')
      + h.group('Dossiers contrôlés', `<p class="meta">L'IA peut lire ces dossiers en mode Agent, et y écrire si tu coches Modification. Rien d'autre sur ton disque.</p>
        ${grants.length ? `<div class="list">${grants.map(gRow).join('')}</div>` : ''}
        <div class="row-b"><button class="btn" data-pl="grant-add">${h.ic('plus')}Ajouter un dossier</button></div>`)
      + h.group('Fichiers créés', `<div class="list"><div class="li"><span>Dossier de sortie<small class="help">Exports, fichiers écrits par l'IA, captures.</small><small class="help path">${esc(p.output)}</small></span><span class="sp"></span>
          <button class="btn" data-pl="out-pick">Changer</button>${p.outputCustom ? '<button class="btn" data-pl="out-reset">Par défaut</button>' : ''}</div></div>`)
      + h.group('', h.adv('places', `<div class="list"><div class="li"><span>Environnements<small class="help">Python de SearXNG et moteur Strata. ${gb(p.envSize)}.</small><small class="help path">${esc(p.env)}</small></span><span class="sp"></span>
          <button class="btn" data-pl="env-pick">Changer</button>${p.envCustom ? '<button class="btn" data-pl="env-reset">Par défaut</button>' : ''}</div>
        <div class="li"><span>Données de Fabro<small class="help">Comptes, chats, réglages. Fixe.</small><small class="help path">${esc(p.shared)}</small></span></div></div>`));
  };

  const pick = (purpose, title) => fabro.tauri.core.invoke('pick_folder', { purpose, title });
  const refresh = () => window.FabroSettings && window.FabroSettings.refresh();
  const say = (m) => (window.FabroUI && window.FabroUI.notice ? window.FabroUI.notice(m) : console.log(m));

  async function act(t) {
    const a = t.dataset.pl;
    try {
      if (a === 'lib-add') { const r = await pick('library', 'Dossier pour les modèles'); if (r) await fabro.invoke('places:addLibrary', r.path); }
      if (a === 'lib-default') await fabro.invoke('places:setDefaultLibrary', t.dataset.id);
      if (a === 'lib-remove') await fabro.invoke('places:removeLibrary', t.dataset.id);
      if (a === 'grant-add') { await pick('controlled', 'Dossier que l\'IA peut utiliser'); }
      if (a === 'grant-remove') await fabro.invoke('places:op', 'revoke', { path: t.dataset.path, keepLibrary: true });
      if (a === 'out-pick') await pick('output', 'Dossier de sortie');
      if (a === 'out-reset') await fabro.invoke('places:op', 'resetOutput');
      if (a === 'env-pick' || a === 'env-reset') {
        let path = '';
        if (a === 'env-pick') { const r = await pick('env', 'Dossier des environnements'); if (!r) return; path = r.path; }
        t.disabled = true; t.textContent = 'Déplacement…';
        await fabro.invoke('places:op', 'setEnv', { path });
        say('Environnements déplacés. SearXNG redémarre à la prochaine recherche.');
      }
    } catch (e) { say(String(e && e.message || e).replace(/^Error: /, '')); }
    refresh();
  }

  document.addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('[data-pl]'); if (t && t.closest('#sbody')) { e.preventDefault(); act(t); } });
  document.addEventListener('change', async (e) => {
    const t = e.target; if (!t.closest || !t.closest('#sbody')) return;
    if (t.dataset.plMove) {
      busy = t.dataset.plMove; refresh();
      try { await fabro.invoke('places:move', t.dataset.plMove, t.value); say('Modèle déplacé.'); }
      catch (err) { say(/NO_SPACE/.test(err.message) ? 'Pas assez de place dans ce dossier.' : /IMPORTED/.test(err.message) ? 'Ce modèle vient d\'une autre app : il reste où il est.' : err.message); }
      busy = ''; refresh();
    }
    if (t.dataset.plWrite) { await fabro.invoke('places:op', 'setGrant', { path: t.dataset.plWrite, write: t.checked }).catch(() => {}); }
  });
  if (window.fabro && fabro.on) fabro.on('dl', (d) => { if (d && d.kind === 'move' && busy) { const el = document.getElementById('pl-move'); if (el && d.total) el.textContent = `Déplacement… ${Math.round(d.received / d.total * 100)} %`; } });
})();
