// Fabro — choix du dossier au téléchargement d'un modèle, moteurs optimisés (ik_llama.cpp, ExLlamaV3) et
// emplacements de Strata dans Réglages › Modèles › Moteurs, mode Turbo (modèle brouillon) dans « Régler ».
/* global fabro */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const gb = (n) => (n == null ? '?' : (n / 2 ** 30).toFixed(n >= 10 * 2 ** 30 ? 0 : 1).replace('.', ',') + ' Go');
  const UI = () => window.FabroUI || {};
  const say = (m) => (UI().notice ? UI().notice(m) : console.log(m));
  const pick = (purpose, title) => fabro.tauri.core.invoke('pick_folder', { purpose, title });
  const refresh = () => window.FabroSettings && window.FabroSettings.refresh();
  const win = () => $('.win') || document.body;

  // ── Où télécharger ? ──────────────────────────────────────────────────────
  // Resolves to a library id, undefined (default, without asking) or null (cancelled).
  async function library(sizeGB) {
    const st = (UI().state && UI().state().settings) || {};
    if (st.askLibrary === false) return undefined;
    let p = await fabro.invoke('places:get').catch(() => null);
    if (!p) return undefined;
    return new Promise((resolve) => {
      let sel = p.defaultLibrary || 'default';
      const sc = document.createElement('div'); sc.className = 'scrim';
      const draw = () => {
        sc.innerHTML = `<div class="dialog where"><div class="hd"><h3>Où ranger ce modèle ?</h3></div>
          ${sizeGB ? `<p class="lead">${String(sizeGB).replace('.', ',')} Go à télécharger.</p>` : ''}
          <div class="list">${p.libraries.map((l) => `<label class="li"><input type="radio" name="lib" value="${esc(l.id)}" ${l.id === sel ? 'checked' : ''}>
            <span>${esc(l.name || l.path)}${l.isDefault ? ' <small class="tag">par défaut</small>' : ''}<small class="help path">${esc(l.path)}</small></span><span class="sp"></span>
            <span class="meta ${sizeGB && l.free != null && l.free < sizeGB * 1e9 * 1.05 ? 'warn' : ''}">${gb(l.free)} libres</span></label>`).join('')}</div>
          <div class="row-b"><button class="btn" data-wh="other">Autre dossier…</button></div>
          <div class="list"><label class="li sw"><span>Ne plus demander<small class="help">Les modèles iront dans le dossier par défaut. Tu peux le changer dans Système › Emplacements.</small></span><span class="sp"></span><input type="checkbox" data-wh="never"><i class="tg"></i></label></div>
          <div class="actions"><button class="btn" data-wh="cancel">Annuler</button><button class="btn pri" data-wh="ok">Télécharger ici</button></div></div>`;
      };
      draw();
      sc.addEventListener('change', (e) => { if (e.target.name === 'lib') sel = e.target.value; });
      sc.onclick = async (e) => {
        const b = e.target.closest('[data-wh]');
        if (e.target === sc || (b && b.dataset.wh === 'cancel')) { sc.remove(); resolve(null); return; }
        if (!b) return;
        if (b.dataset.wh === 'other') {
          try {
            const r = await pick('library', 'Dossier pour ce modèle'); if (!r) return;
            p = await fabro.invoke('places:addLibrary', r.path);
            const l = p.libraries.find((x) => x.path === r.path) || p.libraries[p.libraries.length - 1]; if (l) sel = l.id;
            draw();
          } catch (err) { say(err.message); }
          return;
        }
        if (b.dataset.wh === 'ok') {
          if ($('[data-wh="never"]', sc).checked) { await fabro.invoke('settings:set', { askLibrary: false }).catch(() => {}); if (UI().state) UI().state().settings.askLibrary = false; }
          sc.remove(); resolve(sel);
        }
      };
      win().appendChild(sc);
    });
  }

  // ── Moteurs optimisés ─────────────────────────────────────────────────────
  let prog = {};
  const pct = (p) => (p && p.progress != null ? Math.round(p.progress * 100) + ' %' : '');
  const placeRow = (what, path, custom, act, help) => `<div class="li"><span>${what}<small class="help path">${esc(path || '')}</small>${help ? `<small class="help">${help}</small>` : ''}</span><span class="sp"></span>
    <button class="btn" data-xe="${act}">Changer</button>${custom ? `<button class="btn" data-xe="${act}-reset">Par défaut</button>` : ''}</div>`;

  async function html() {
    const s = await fabro.invoke('alt:status').catch(() => null);
    if (!s) return '';
    const ik = s.ik, tb = s.tabby, sr = s.strata;
    const busy = (id) => prog[id] && prog[id].status === 'installing';
    const line = (id) => (prog[id] ? `<span class="meta" data-xprog="${id}">${esc(prog[id].step || prog[id].error || '')} ${pct(prog[id])}</span>` : `<span class="meta" data-xprog="${id}"></span>`);
    let h = `<div class="group"><h5>Moteurs optimisés</h5><p class="help" style="margin:0 0 8px">Plus rapides que llama.cpp dans certains cas : jusqu'à 2 fois selon le modèle et la machine. Fabro garde llama.cpp en secours.</p><div class="list">`;
    h += `<div class="li col"><div class="row-h"><span><b>ik_llama.cpp</b><small class="help">Mêmes fichiers GGUF que llama.cpp, n'importe quel modèle. Plus rapide sur processeur et quand un gros modèle MoE ne tient pas en entier sur la carte graphique : les experts restent en RAM, le reste va sur la carte. Projet open source (MIT).</small></span><span class="sp"></span>
      <span class="dot ${ik.installed ? 'ok' : ''}"></span><span class="meta state">${ik.installed ? 'Installé' + (ik.variant ? ' (' + esc(ik.variant) + ')' : '') : 'Pas installé'}</span></div>
      <div class="row-b">${ik.installed ? `<button class="btn" data-xe="ik-remove">Désinstaller</button><span class="meta">Choisis-le par modèle : Modèles › Régler › Moteur.</span>` : `<button class="btn pri" data-xe="ik-install" ${busy('ik') ? 'disabled' : ''}>Installer</button>`}${line('ik')}</div>
      ${placeRow('Emplacement', ik.dir && ik.dir.path, ik.dir && ik.dir.custom, 'ik-dir')}</div>`;
    h += `<div class="li col"><div class="row-h"><span><b>ExLlamaV3</b> <span class="tag beta">bêta</span><small class="help">Pour les cartes NVIDIA. Modèles au format EXL3, souvent plus rapides que GGUF quand tout tient sur la carte. Passe par TabbyAPI, installé et lancé par Fabro (PyTorch compris : environ 5 Go).</small></span><span class="sp"></span>
      <span class="dot ${tb.running ? 'ok' : ''}"></span><span class="meta state">${tb.running ? 'En marche' : tb.installed ? 'Installé' : 'Pas installé'}</span></div>
      ${tb.supported ? `<p class="help">${esc(tb.supported)}</p>` : `<div class="row-b">${tb.installed ? `${tb.running ? '<button class="btn" data-xe="tabby-stop">Arrêter</button>' : ''}<button class="btn" data-xe="tabby-remove">Désinstaller</button>` : `<button class="btn pri" data-xe="tabby-install" ${busy('tabby') ? 'disabled' : ''}>Installer</button>`}${line('tabby')}</div>`}
      ${placeRow('Emplacement', tb.dir && tb.dir.path, tb.dir && tb.dir.custom, 'tabby-dir')}
      ${tb.installed ? `<div class="exl3"><div class="row-b"><input type="search" id="exl3-q" placeholder="Chercher un modèle EXL3 sur Hugging Face (ex. Qwen3 8B)"><button class="btn" data-xe="exl3-search">Chercher</button></div><div id="exl3-res"></div><div id="exl3-local"></div></div>` : ''}</div>`;
    h += `</div></div><div class="group"><h5>Strata : emplacements</h5><div class="list">
      ${placeRow('Programme Strata', sr.dir && sr.dir.path, sr.dir && sr.dir.custom, 'strata-dir')}
      ${sr.installed ? placeRow('Modèles téléchargés par Strata', sr.data, !!(sr.data && sr.dir && !String(sr.data).startsWith(sr.dir.path)), 'strata-data', 'Ils peuvent peser plusieurs dizaines de Go : choisis un SSD rapide.') : ''}</div></div>`;
    setTimeout(localExl3, 0);
    return h;
  }

  async function localExl3() {
    const box = $('#exl3-local'); if (!box) return;
    const l = await fabro.invoke('exl3:list').catch(() => []);
    box.innerHTML = l.length ? `<h6>Sur ton ordinateur</h6>${l.map((m) => `<div class="li"><span>${esc(m.repo || m.name)} <small class="tag">${esc(m.rev || '')}</small><small class="help path">${esc(m.path)}</small></span><span class="sp"></span><span class="meta">${gb(m.size)}</span></div>`).join('')}<p class="help">Ils sont dans le menu des modèles (« Sur ton ordinateur »).</p>` : '';
  }

  async function search() {
    const q = $('#exl3-q').value.trim(), res = $('#exl3-res');
    res.innerHTML = '<p class="meta">Recherche…</p>';
    const l = await fabro.invoke('exl3:search', q).catch((e) => { res.textContent = e.message; return null; });
    if (!l) return;
    res.innerHTML = l.length ? l.map((m) => `<div class="li"><span>${esc(m.repo)}<small class="help">${m.downloads} téléchargements</small></span><span class="sp"></span><button class="btn" data-xe="exl3-pick" data-repo="${esc(m.repo)}">Choisir</button></div>`).join('') : '<p class="meta">Aucun modèle EXL3 trouvé.</p>';
  }

  async function pickVariant(repo, row) {
    row.innerHTML = `<span>${esc(repo)}<small class="help">Lecture des versions…</small></span>`;
    const v = await fabro.invoke('exl3:variants', repo).catch(() => []);
    if (!v.length) { row.innerHTML = `<span>${esc(repo)}<small class="help">Pas de version EXL3 lisible.</small></span>`; return; }
    const best = v.find((x) => /^4\.0/.test(x.rev)) || v.find((x) => x.rev !== 'main') || v[0];
    row.innerHTML = `<span>${esc(repo)}<small class="help">Plus de bits par poids : meilleure qualité, plus de mémoire.</small></span><span class="sp"></span>
      <select data-variant>${v.map((x) => `<option value="${esc(x.rev)}" data-size="${x.size}" ${x === best ? 'selected' : ''}>${esc(x.rev)} · ${gb(x.size)}</option>`).join('')}</select>
      <button class="btn pri" data-xe="exl3-dl" data-repo="${esc(repo)}">Télécharger</button>`;
  }

  async function exl3Download(repo, row) {
    const s = $('[data-variant]', row), rev = s.value, size = +s.selectedOptions[0].dataset.size;
    const lib = await library(+(size / 1e9).toFixed(1)); if (lib === null) return;
    row.innerHTML = `<span>${esc(repo)} ${esc(rev)}<small class="help" data-xprog="exl3-dl">Téléchargement…</small></span>`;
    try { await fabro.invoke('exl3:download', { repo, rev, library: lib }); say('Le modèle EXL3 est téléchargé.'); localExl3(); row.remove(); }
    catch (e) { say('Téléchargement interrompu : ' + e.message); }
  }

  async function install(id) {
    prog[id] = { status: 'installing', step: 'Préparation…', progress: 0 }; refresh();
    try { await fabro.invoke('alt:install', id); delete prog[id]; say(id === 'ik' ? 'ik_llama.cpp est installé.' : 'ExLlamaV3 est installé.'); }
    catch (e) { prog[id] = { status: 'error', error: e.message }; say(e.message.slice(0, 300)); }
    refresh();
  }

  async function act(t) {
    const a = t.dataset.xe;
    try {
      if (a === 'ik-install') return install('ik');
      if (a === 'tabby-install') return install('tabby');
      if (a === 'ik-remove' || a === 'tabby-remove') { await fabro.invoke('alt:remove', a.split('-')[0]); return refresh(); }
      if (a === 'tabby-stop') { await fabro.invoke('engines:stop', 'exl3'); return refresh(); }
      if (/-dir(-reset)?$/.test(a)) {
        const name = a.split('-')[0];
        let dir = null;
        if (!a.endsWith('-reset')) { const r = await pick('env', 'Dossier pour ' + ({ ik: 'ik_llama.cpp', tabby: 'ExLlamaV3', strata: 'Strata' }[name])); if (!r) return; dir = r.path; }
        t.disabled = true; t.textContent = 'Déplacement…';
        await fabro.invoke('alt:setDir', name, dir); return refresh();
      }
      if (a === 'strata-data' || a === 'strata-data-reset') {
        let dir = null;
        if (a === 'strata-data') { const r = await pick('env', 'Dossier des modèles Strata'); if (!r) return; dir = r.path; }
        t.disabled = true; t.textContent = 'Déplacement…';
        await fabro.invoke('alt:strataData', dir); return refresh();
      }
      if (a === 'exl3-search') return search();
      if (a === 'exl3-pick') return pickVariant(t.dataset.repo, t.closest('.li'));
      if (a === 'exl3-dl') return exl3Download(t.dataset.repo, t.closest('.li'));
    } catch (e) { say(e.message); refresh(); }
  }
  document.addEventListener('click', (e) => { const t = e.target.closest('[data-xe]'); if (t) { e.preventDefault(); act(t); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'exl3-q') search(); });
  fabro.on('engines', (d) => {
    if (!d || !d.progress) return;
    const p = d.progress, el = document.querySelector(`[data-xprog="${d.id}"]`);
    if (d.id === 'exl3-dl') { if (el) el.textContent = `Téléchargement… ${p.total ? Math.round(p.received / p.total * 100) : 0} % (${gb(p.received)} / ${gb(p.total)})`; return; }
    prog[d.id] = p; if (el) el.textContent = `${p.step || ''} ${pct(p)}`;
  });

  // ── Turbo : modèle brouillon ──────────────────────────────────────────────
  async function fillDrafts(el) {
    el.dataset.done = '1';
    const key = el.dataset.drafts, cur = el.dataset.cur || '';
    const l = await fabro.invoke('alt:drafts', key).catch(() => []);
    const k = `modelCfg.${key}.draft`;
    el.innerHTML = `<span>Turbo<small class="help">${l.length ? 'Un petit modèle compatible propose les mots, le gros les vérifie. Souvent 1,5 à 2 fois plus rapide, même réponse. Utilise un peu plus de mémoire.' : 'Aucun petit modèle compatible sur ton ordinateur. Il faut un modèle de la même famille, avec le même vocabulaire, au moins 2 fois plus petit.'}</small></span>
      ${l.length ? `<select data-k="${esc(k)}"><option value="">Désactivé</option>${l.map((m) => `<option value="${esc(m.path)}" ${m.path === cur ? 'selected' : ''}>${esc(m.name)} (${String(m.sizeGB).replace('.', ',')} Go)</option>`).join('')}</select>` : ''}`;
  }
  new MutationObserver(() => { document.querySelectorAll('[data-drafts]:not([data-done])').forEach(fillDrafts); }).observe(document.documentElement, { childList: true, subtree: true });

  window.FabroWhere = { library };
  window.FabroEnginesMore = { html };
})();
