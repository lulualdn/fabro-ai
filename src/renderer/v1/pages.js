'use strict';
// Fabro v1 pages: everything that used to live only in the previous interface, rebuilt in the new one.
//   models   — models on this PC, downloads, recommended models, Hugging Face search, the engines (llama.cpp,
//              ik_llama.cpp, MLX, LiteRT-LM, Strata) and the arena that picks the fastest one per model
//   library  — every artifact (pages, documents, slides, drawings), with versions and exports
//   projects — files the AI reads for a subject, and the conversations about it
//   auto     — scheduled tasks and the AI's own reminders
//   memory   — what Fabro remembers about you, its notebook, the knowledge bases and the guides
// Same main-process API as before (window.api). Rendered into the main area by app.js (S.view = one of these).
window.V1Pages = (function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const L = (fr, en) => (V1.lang === 'fr' ? fr : en);
  const esc = (s) => V1.esc(s);
  const ic = (n) => V1.ic(n);
  const fmtB = (b) => (!b ? '' : b >= 1e9 ? (b / 1e9).toFixed(1) + (V1.lang === 'fr' ? ' Go' : ' GB') : (b / 1e6).toFixed(0) + (V1.lang === 'fr' ? ' Mo' : ' MB'));
  const ago = (t) => { if (!t) return ''; const m = Math.round((Date.now() - t) / 60000); if (m < 1) return L('à l’instant', 'just now'); if (m < 60) return L(`il y a ${m} min`, `${m} min ago`); const h = Math.round(m / 60); if (h < 36) return L(`il y a ${h} h`, `${h} h ago`); return new Date(t).toLocaleDateString(V1.lang); };
  const P = { models: {}, library: {}, projects: {}, auto: {}, memory: {} };
  let box = null, view = null;

  const PAGES = () => [
    ['models', 'cpu', L('Modèles et moteurs', 'Models and engines')],
    ['library', 'grid', L('Bibliothèque', 'Library')],
    ['projects', 'folder', L('Projets', 'Projects')],
    ['auto', 'clock', L('Automatisations', 'Automations')],
    ['memory', 'brain', L('Mémoire', 'Memory')],
  ];
  const head = (title, lead, acts = '') => `<div class="pg-head"><div><h2>${title}</h2>${lead ? `<p class="lead">${lead}</p>` : ''}</div><div class="pg-acts">${acts}</div></div>`;
  const sec = (title, body, acts = '') => `<section class="pg-sec"><div class="pg-sec-h"><h3>${title}</h3>${acts}</div>${body}</section>`;
  const empty = (txt) => `<p class="pg-empty">${txt}</p>`;

  function render(v, el) {
    view = v; box = el || box; if (!box) return;
    const f = { models, library, projects, auto, memory }[v];
    box.innerHTML = `<div class="pages"><div class="col wide">${f ? f() : ''}</div></div>`;
    after(v);
  }
  const again = () => { if (box && box.isConnected && view) { const sc = $('.pages', box); const y = sc ? sc.scrollTop : 0; render(view); const n = $('.pages', box); if (n) n.scrollTop = y; } };

  // ───────────────────────────── models and engines ─────────────────────────────
  const FIT = () => ({ great: ['ok', L('Très bien', 'Great')], good: ['ok', L('Bien', 'Good')], ok: ['mid', L('Correct', 'OK')], 'too-big': ['ko', L('Trop gros', 'Too big')], 'needs-gpu': ['ko', L('Carte graphique requise', 'Needs a GPU')] });
  function loadModels() {
    const M = P.models; if (M.loading) return; M.loading = true;
    Promise.all([api.models.installed().catch(() => ({ local: [], downloads: [] })), api.models.catalog().catch(() => null), api.engines.status().catch(() => null), api.engine.status().catch(() => null)])
      .then(([inst, cat, eng, llama]) => { Object.assign(M, { inst, cat, eng, llama, ready: true, loading: false }); if (view === 'models') again(); });
  }
  function models() {
    const M = P.models; if (!M.ready) { loadModels(); return head(L('Modèles et moteurs', 'Models and engines'), '') + empty(L('Chargement…', 'Loading…')); }
    const S = V1.S; const sel = V1.refKey(S.settings.selectedModel); const big = V1.refKey((S.settings.v1 || {}).bigModel);
    const local = (M.inst && M.inst.local) || []; const dls = ((M.inst && M.inst.downloads) || []).filter((d) => ['queued', 'downloading', 'paused', 'verifying'].includes(d.status));
    const winners = (M.eng && M.eng.winners) || {}; const engName = (id) => ((M.eng && M.eng.engines) || []).find((e) => e.id === id)?.name || id;
    const specs = (M.cat && M.cat.specs) || {};
    const specLine = [specs.gpuName || specs.gpu, specs.vramGB ? `${specs.vramGB} ${L('Go de mémoire vidéo', 'GB video memory')}` : '', specs.ramGB ? `${specs.ramGB} ${L('Go de RAM', 'GB RAM')}` : ''].filter(Boolean).join(' · ');
    const mine = local.length ? `<div class="mlist">${local.map((m) => {
      const k = `l:${m.id}`; const w = winners[m.id];
      const tags = [m.vision && L('voit les images', 'sees images'), fmtB(m.sizeBytes), w && w.backend !== 'llamacpp' && `${L('moteur', 'engine')} : ${engName(w.backend)}`].filter(Boolean).join(' · ');
      return `<div class="mrow"><div class="grow"><b>${esc(m.name)}</b><small>${esc(tags)}</small></div>
        ${V1.refKey({ backend: 'local', id: m.id }) === sel || k === sel ? `<span class="pill ok">${L('Par défaut', 'Default')}</span>` : `<button class="btn" data-act="pg:use" data-id="${esc(m.id)}">${L('Par défaut', 'Make default')}</button>`}
        ${V1.refKey({ backend: 'local', id: m.id }) === big ? `<span class="pill">${L('Gros modèle', 'Big model')}</span>` : `<button class="btn ghost" data-act="pg:big" data-id="${esc(m.id)}">${L('Gros modèle', 'Big model')}</button>`}
        <button class="ib" data-act="pg:mdel" data-id="${esc(m.id)}" title="${L('Supprimer', 'Delete')}">${ic('trash')}</button></div>`;
    }).join('')}</div>` : empty(L('Aucun modèle sur cet ordinateur. Choisis-en un plus bas.', 'No model on this computer yet. Pick one below.'));
    const dl = dls.length ? sec(L('Téléchargements', 'Downloads'), dls.map((d) => { const p = d.total ? d.received / d.total : 0; return `<div class="mrow"><div class="grow"><b>${esc(d.name || d.repo)}</b><small>${d.status === 'paused' ? L('En pause', 'Paused') : d.status === 'verifying' ? L('Vérification…', 'Checking…') : `${Math.round(p * 100)} % · ${fmtB(d.received)} / ${fmtB(d.total)}${d.speed ? ` · ${fmtB(d.speed)}/s` : ''}`}</small><div class="bar"><i style="width:${(p * 100).toFixed(1)}%"></i></div></div>
      ${d.status === 'paused' ? `<button class="btn" data-act="pg:dlresume" data-id="${esc(d.id)}">${L('Reprendre', 'Resume')}</button>` : `<button class="btn" data-act="pg:dlpause" data-id="${esc(d.id)}">${L('Pause', 'Pause')}</button>`}<button class="ib" data-act="pg:dlcancel" data-id="${esc(d.id)}" title="${L('Annuler', 'Cancel')}">${ic('x')}</button></div>`; }).join('')) : '';
    const rec = ((M.cat && M.cat.items) || []).filter((m) => !m.installed && !dls.some((d) => d.repo === m.repo));
    const order = { great: 0, good: 1, ok: 2, 'needs-gpu': 3, 'too-big': 4 };
    rec.sort((a, b) => (a.id === M.cat.recommended ? -1 : b.id === M.cat.recommended ? 1 : (order[a.fit] ?? 5) - (order[b.fit] ?? 5) || a.sizeGB - b.sizeGB));
    const showAll = M.allCat; const recList = showAll ? rec : rec.filter((m) => m.fit !== 'too-big').slice(0, 8);
    const catalog = sec(L('Pour cet ordinateur', 'For this computer'), `${specLine ? `<p class="hint">${esc(specLine)}</p>` : ''}<div class="mgrid">${recList.map((m) => { const f = FIT()[m.fit] || ['mid', m.fit]; return `<div class="mcard${m.id === M.cat.recommended ? ' rec' : ''}">
        <div class="mtop"><b>${esc(m.name)}</b>${m.id === M.cat.recommended ? `<span class="pill ok">${L('Conseillé', 'Recommended')}</span>` : ''}</div>
        <small>${esc(m.by || '')} · ${esc(m.params || '')} · ${m.sizeGB} ${L('Go', 'GB')}${(m.tags || []).includes('vision') ? ' · ' + L('voit les images', 'sees images') : ''}${(m.tags || []).includes('code') ? ' · code' : ''}</small>
        <div class="mfoot"><span class="pill ${f[0]}">${f[1]}</span><button class="btn${m.id === M.cat.recommended ? ' pri' : ''}" data-act="pg:dl" data-id="${esc(m.id)}" ${m.blocked ? 'disabled' : ''}>${ic('dl')}${L('Télécharger', 'Download')}</button></div></div>`; }).join('')}</div>
      ${rec.length > recList.length || showAll ? `<button class="btn ghost" data-act="pg:allcat">${showAll ? L('Moins', 'Less') : L(`Tout voir (${rec.length})`, `See all (${rec.length})`)}</button>` : ''}`);
    const hf = sec(L('Chercher sur Hugging Face', 'Search Hugging Face'), `<form class="pg-search" data-form="hf"><input class="in" name="q" placeholder="${L('ex. qwen coder, mistral, gemma…', 'e.g. qwen coder, mistral, gemma…')}" value="${esc(M.q || '')}"><button class="btn">${ic('search')}${L('Chercher', 'Search')}</button></form>
      ${M.searching ? empty(L('Recherche…', 'Searching…')) : ''}
      ${(M.results || []).map((r) => `<div class="mrow"><div class="grow"><b>${esc(r.id || r.repo)}</b><small>${[r.downloads && `${r.downloads.toLocaleString()} ${L('téléchargements', 'downloads')}`, r.likes && `${r.likes} ♥`].filter(Boolean).join(' · ')}</small>
        ${M.files && M.files.repo === (r.id || r.repo) ? `<div class="files">${(M.files.list || []).slice(0, 20).map((f) => `<button class="chip" data-act="pg:dlfile" data-repo="${esc(M.files.repo)}" data-file="${esc(f.file || f.name || f.path)}">${esc(f.quant || f.file || f.name)} · ${fmtB(f.size)}</button>`).join('') || esc(M.files.error || '')}</div>` : ''}</div>
        <button class="btn ghost" data-act="pg:files" data-repo="${esc(r.id || r.repo)}">${L('Fichiers', 'Files')}</button></div>`).join('')}`);
    return head(L('Modèles et moteurs', 'Models and engines'), L('Les modèles tournent sur ton ordinateur. Fabro mesure les moteurs et garde le plus rapide, à qualité égale.', 'Models run on your computer. Fabro measures the engines and keeps the fastest one at equal quality.'))
      + sec(L('Sur cet ordinateur', 'On this computer'), mine) + dl + catalog + engines() + arena() + llama() + hf;
  }
  function engines() {
    const M = P.models; const list = (M.eng && M.eng.engines) || [];
    const inst = M.installing || {};
    return sec(L('Moteurs', 'Engines'), `<div class="mlist">${list.map((e) => {
      const off = !!(((V1.S.settings.engines || {}).off) || {})[e.id];
      let act = '';
      if (e.id === 'llamacpp') act = `<span class="pill ok">${L('Référence', 'Reference')}</span>`;
      else if (!e.available) act = `<span class="pill ko">${esc(L(e.whyFr || e.why, e.why))}</span>`;
      else if (inst[e.id] != null) act = `<span class="mono">${Math.round(inst[e.id] * 100)} %</span>`;
      else if (e.id === 'ik_llama') act = `<label class="btn">${e.installed ? L('Changer le fichier', 'Change file') : L('Choisir llama-server', 'Choose llama-server')}<input type="file" hidden data-pick="ik"></label>`;
      else if (e.id === 'strata') act = e.installed ? (e.running ? `<span class="pill ok">${L('En marche', 'Running')}</span><button class="btn" data-act="pg:strataBig">${L('Gros modèle', 'Big model')}</button>` : `<button class="btn" data-act="pg:strataStart">${L('Démarrer', 'Start')}</button>`) : `<button class="btn" data-act="pg:einstall" data-id="strata">${L('Installer', 'Install')}</button>`;
      else if (!e.installed) act = `<button class="btn" data-act="pg:einstall" data-id="${e.id}">${L('Installer', 'Install')}</button>`;
      else act = `<button class="tog ${off ? '' : 'on'}" data-act="pg:etog" data-id="${e.id}" aria-pressed="${!off}" title="${L('Dans l’arène', 'In the arena')}"></button>`;
      return `<div class="mrow"><div class="grow"><b>${esc(e.name)}${e.experimental ? ` <span class="pill">${L('expérimental', 'experimental')}</span>` : ''}</b><small>${esc(L(e.noteFr || e.note, e.note))}${e.why && e.available ? ' · ' + esc(L(e.whyFr || e.why, e.why)) : ''}</small></div>${act}</div>`;
    }).join('')}</div>`);
  }
  function arena() {
    const M = P.models; const local = (M.inst && M.inst.local) || [];
    if (!local.length) return '';
    const pick = M.arenaModel || (V1.S.settings.selectedModel || {}).id || local[0].id;
    const w = ((M.eng && M.eng.winners) || {})[pick];
    const rows = (M.arenaLive && M.arenaLive.model === pick ? M.arenaLive.results : null) || (w && w.results) || [];
    const name = (id) => (((M.eng && M.eng.engines) || []).find((e) => e.id === id) || {}).name || id;
    const checks = (c) => (c ? `${Object.values(c).filter(Boolean).length}/${Object.keys(c).length}` : '–');
    const table = rows.length ? `<table class="pg-table"><thead><tr><th>${L('Moteur', 'Engine')}</th><th>tok/s</th><th>${L('1er mot', '1st word')}</th><th>${L('Lecture', 'Prompt')}</th><th>${L('Qualité', 'Quality')}</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr class="${w && w.backend === r.engine && !M.arenaRun ? 'win' : ''}"><td>${esc(name(r.engine))}${r.variant && r.variant !== 'base' ? ` <small>+ ${esc(r.variant)}</small>` : ''}</td><td class="mono">${r.tokPerSec ?? '–'}</td><td class="mono">${r.ttftMs != null ? r.ttftMs + ' ms' : '–'}</td><td class="mono">${r.promptTokPerSec ? r.promptTokPerSec + ' tok/s' : '–'}</td><td class="mono">${checks(r.checks)}</td><td>${r.error ? `<span class="pill ko" title="${esc(r.error)}">${L('erreur', 'error')}</span>` : r.out ? `<span class="pill ko">${esc(r.out)}</span>` : w && w.backend === r.engine && !M.arenaRun ? `<span class="pill ok">${L('gagnant', 'winner')}</span>` : ''}</td></tr>`).join('')}</tbody></table>` : '';
    return sec(L('Arène', 'Arena'), `<p class="hint">${L('Pour le modèle choisi : llama.cpp seul, avec MTP, n-gram ou DFlash, puis chaque autre moteur installé. Vitesse, premier mot, lecture d’un long texte, et 6 vérifications de qualité dont 2 appels d’outils. Un moteur qui rate ce que llama.cpp réussit est éliminé. L’arène se relance seule après une mise à jour d’un moteur.', 'For the chosen model: llama.cpp alone, with MTP, n-gram or DFlash, then every other installed engine. Speed, first word, reading a long text, and 6 quality checks including 2 tool calls. An engine that fails what llama.cpp passes is eliminated. The arena runs again by itself after an engine update.')}</p>
      <div class="pg-row"><select class="in" data-set-arena>${local.map((m) => `<option value="${esc(m.id)}"${m.id === pick ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
      ${M.arenaRun ? `<button class="btn" data-act="pg:arenaStop">${L('Arrêter', 'Stop')}</button><span class="hint">${esc(M.arenaStep || '')}</span>` : `<button class="btn pri" data-act="pg:arena" data-id="${esc(pick)}">${w ? L('Relancer', 'Run again') : L('Lancer l’arène', 'Run the arena')}</button>${w ? `<span class="hint">${L('Gagnant', 'Winner')} : ${esc(name(w.backend))} · ${ago(w.at)}</span>` : ''}`}</div>${table}`);
  }
  function llama() {
    const st = P.models.llama || {};
    return sec('llama.cpp', `<div class="mrow"><div class="grow"><b>${esc(st.version || st.tag || st.build || L('Version installée', 'Installed build'))}</b><small>${esc([st.variant, st.status, st.error].filter(Boolean).join(' · '))}</small></div>
      <button class="btn" data-act="pg:lupdate">${L('Chercher une mise à jour', 'Check for update')}</button><button class="btn ghost" data-act="pg:lreinstall">${L('Réinstaller', 'Reinstall')}</button><button class="btn ghost" data-act="pg:llogs">${L('Journal', 'Log')}</button></div>`);
  }
  if (window.api && api.on) {
    api.on('engines:event', (e) => {
      const M = P.models;
      if (e.type === 'install') { M.installing = { ...(M.installing || {}), [e.id]: e.progress }; if (e.done) { delete M.installing[e.id]; M.ready = false; } }
      if (e.type === 'arena') {
        M.arenaStep = `${e.engine ? (((M.eng && M.eng.engines) || []).find((x) => x.id === e.engine) || {}).name || e.engine : ''} ${e.phase === 'quality' ? L('vérifie la qualité…', 'checks quality…') : e.phase === 'start' ? L('démarre…', 'starts…') : e.phase === 'error' ? L('erreur', 'error') : ''}`.trim();
        if (e.phase === 'done' || e.phase === 'error') { const live = M.arenaLive || { model: M.arenaModel, results: [] }; if (e.engine) live.results = [...live.results.filter((r) => r.engine !== e.engine), { engine: e.engine, ...e }]; M.arenaLive = live; }
      }
      if (e.type === 'fallback') V1.toast(L(`${e.from} a échoué : llama.cpp prend le relais.`, `${e.from} failed: llama.cpp takes over.`));
      if (view === 'models') again();
    });
    api.on('models:progress', () => { if (view !== 'models') return; clearTimeout(P.models.t); P.models.t = setTimeout(() => { api.models.installed().then((i) => { P.models.inst = i; again(); }).catch(() => {}); }, 700); });
  }

  // ───────────────────────────── library ─────────────────────────────
  const TYPES = () => [['all', L('Tout', 'All')], ['html', L('Pages', 'Pages')], ['document', L('Documents', 'Documents')], ['slides', L('Diapos', 'Slides')], ['svg', L('Dessins', 'Drawings')], ['code', 'Code']];
  function library() {
    const B = P.library;
    if (!B.list) { api.artifacts.list().then((l) => { B.list = l || []; again(); }).catch(() => { B.list = []; again(); }); return head(L('Bibliothèque', 'Library'), '') + empty(L('Chargement…', 'Loading…')); }
    const f = B.f || 'all'; const q = (B.q || '').toLowerCase();
    const l = B.list.filter((a) => (f === 'all' || a.type === f || (f === 'html' && /page|web/.test(a.type))) && (!q || String(a.title || '').toLowerCase().includes(q)));
    for (const a of l.slice(0, 60)) if (!B.thumbs) B.thumbs = {};
    const grid = l.length ? `<div class="agrid">${l.map((a) => `<button class="acard" data-act="art" data-id="${esc(a.id)}"><span class="thumb" data-thumb="${esc(a.id)}">${(B.thumbs || {})[a.id] ? `<img src="${(B.thumbs || {})[a.id]}" alt="">` : `<i>${esc((a.type || '?').slice(0, 4))}</i>`}</span><b>${esc(a.title || L('Sans titre', 'Untitled'))}</b><small>${esc(TYPES().find((x) => x[0] === a.type)?.[1] || a.type)} · ${a.versions} v · ${ago(a.updated)}</small></button>`).join('')}</div>`
      : empty(L('Rien ici pour l’instant. Demande une page, un CV ou des diapos dans une discussion.', 'Nothing here yet. Ask for a page, a CV or slides in a conversation.'));
    return head(L('Bibliothèque', 'Library'), L('Tout ce que Fabro a fabriqué pour toi : pages, documents, diapos, dessins.', 'Everything Fabro made for you: pages, documents, slides, drawings.'),
      `<input class="in" data-lib-q placeholder="${L('Chercher', 'Search')}" value="${esc(B.q || '')}">`)
      + `<div class="seg pg-filter">${TYPES().map(([k, lb]) => `<button data-act="pg:lf" data-v="${k}" class="${f === k ? 'on' : ''}">${lb}</button>`).join('')}</div>` + grid;
  }
  function loadThumbs() {
    const B = P.library; B.thumbs = B.thumbs || {};
    for (const el of $$('[data-thumb]', box).slice(0, 40)) {
      const id = el.dataset.thumb; if (B.thumbs[id] !== undefined) continue; B.thumbs[id] = null;
      api.artifacts.thumb(id).then((u) => { const src = typeof u === 'string' ? u : u && (u.dataUrl || u.url); if (!src) return; B.thumbs[id] = src; const x = $(`[data-thumb="${CSS.escape(id)}"]`, box); if (x) x.innerHTML = `<img src="${src}" alt="">`; }).catch(() => {});
    }
  }
  // the viewer: versions, export, share, delete
  async function openArtifact(id, v) {
    const a = await api.artifacts.get(id).catch(() => null); if (!a) return;
    const vs = a.versions || []; const vi = v == null ? vs.length - 1 : Math.max(0, Math.min(vs.length - 1, v));
    const content = String((vs[vi] || {}).content || '');
    const html = /^(html|svg|page|slides|web|document)$/.test(a.type) || /^\s*<(!doctype|html|svg)/i.test(content);
    V1.sheet(`<div class="av-head"><h2>${esc(a.title || L('Artefact', 'Artifact'))}</h2>
      ${vs.length > 1 ? `<div class="seg">${vs.map((_, i) => `<button data-act="pg:av" data-id="${esc(a.id)}" data-v="${i}" class="${i === vi ? 'on' : ''}">v${i + 1}</button>`).join('')}</div>` : ''}
      <span class="sp"></span>
      <button class="btn" data-act="pg:export" data-id="${esc(a.id)}" data-v="${vi}" data-fmt="pdf">PDF</button>
      ${/document|html|markdown/.test(a.type) ? `<button class="btn" data-act="pg:export" data-id="${esc(a.id)}" data-v="${vi}" data-fmt="docx">Word</button>` : ''}
      <button class="btn" data-act="pg:export" data-id="${esc(a.id)}" data-v="${vi}" data-fmt="html">HTML</button>
      <button class="btn" data-act="share-art" data-id="${esc(a.id)}">${ic('share')}${L('Partager', 'Share')}</button>
      <button class="ib" data-act="pg:adel" data-id="${esc(a.id)}" title="${L('Supprimer', 'Delete')}">${ic('trash')}</button>
      <button class="ib" data-act="close" title="${L('Fermer', 'Close')}">${ic('x')}</button></div>
      <div class="viewer">${html ? '<iframe sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>' : `<pre>${esc(content)}</pre>`}</div>`, 'wide');
    if (html) { const fr = $('.viewer iframe'); const u = await api.exporter.preview(content).catch(() => null); if (u) fr.src = u; else fr.srcdoc = content; }
  }
  async function exportArt(id, v, fmt) {
    const a = await api.artifacts.get(id).catch(() => null); if (!a) return;
    const c = String(((a.versions || [])[v] || {}).content || '');
    try {
      let r;
      if (fmt === 'docx') { try { r = await api.artifacts.exportOffice(a.id, v, 'docx'); } catch { r = await api.exporter.save({ name: a.title, format: 'docx', blocks: [{ type: 'p', text: c.replace(/<[^>]+>/g, ' ') }] }); } }
      else r = await api.exporter.save({ name: a.title, format: fmt, html: c, content: c, landscape: a.type === 'slides', artId: a.id, v, type: a.type });
      if (r && (r.path || r.ok)) V1.toast(L('Exporté', 'Exported'));
    } catch (e) { V1.toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'err'); }
  }

  // ───────────────────────────── projects ─────────────────────────────
  function projects() {
    const J = P.projects;
    if (!J.list) { Promise.all([api.projects.list(), api.projects.ragStatus().catch(() => null)]).then(([l, r]) => { J.list = l || []; J.rag = r; again(); }).catch(() => { J.list = []; again(); }); return head(L('Projets', 'Projects'), '') + empty(L('Chargement…', 'Loading…')); }
    if (J.cur) return project();
    return head(L('Projets', 'Projects'), L('Un projet regroupe des fichiers et les discussions d’un même sujet. Fabro lit les fichiers et cite la page.', 'A project groups the files and conversations of one subject. Fabro reads the files and cites the page.'), `<button class="btn pri" data-act="pg:pnew">${ic('plus')}${L('Nouveau projet', 'New project')}</button>`)
      + (J.list.length ? `<div class="pgrid">${J.list.map((p) => `<button class="pcard" data-act="pg:popen" data-id="${esc(p.id)}"><b>${esc(p.name || L('Sans nom', 'Untitled'))}</b><small>${esc(p.description || '')}</small><span class="hint">${(p.files || []).length || p.fileCount || 0} ${L('fichiers', 'files')} · ${ago(p.updated || p.created)}</span></button>`).join('')}</div>`
        : empty(L('Pas encore de projet. Crée-en un pour un cours, un client, un mémoire…', 'No project yet. Create one for a course, a client, a thesis…')));
  }
  function project() {
    const J = P.projects; const p = J.cur;
    const files = p.files || [];
    const rag = J.rag || {};
    return `<button class="chip" data-act="pg:pback">${ic('back')}${L('Projets', 'Projects')}</button>`
      + head(`<input class="in title-in" data-pfield="name" value="${esc(p.name || '')}" placeholder="${L('Nom du projet', 'Project name')}">`, '', `<button class="btn pri" data-act="pg:pchat" data-id="${esc(p.id)}">${ic('plus')}${L('Discuter dans ce projet', 'Chat in this project')}</button><button class="ib" data-act="pg:pdel" data-id="${esc(p.id)}" title="${L('Supprimer', 'Delete')}">${ic('trash')}</button>`)
      + `<label class="field">${L('Consignes pour l’IA dans ce projet', 'Instructions for the AI in this project')}<textarea class="in" rows="3" data-pfield="instructions" placeholder="${L('ex. Réponds comme un prof de physique, cite toujours la page.', 'e.g. Answer like a physics teacher, always cite the page.')}">${esc(p.instructions || '')}</textarea></label>`
      + sec(L('Fichiers', 'Files'), `<div class="dropzone" data-pdrop>${L('Dépose des fichiers ici (PDF, Word, Excel, PowerPoint, texte, code…) ou', 'Drop files here (PDF, Word, Excel, PowerPoint, text, code…) or')} <button class="btn" data-act="pg:padd" data-id="${esc(p.id)}">${L('choisis-les', 'choose them')}</button></div>
        ${files.map((f) => `<div class="mrow"><div class="grow"><b>${esc(f.name)}</b><small>${esc([fmtB(f.size), f.status === 'ready' || f.status === 'indexed' ? `${f.chunks || 0} ${L('passages', 'passages')}` : f.status, f.error].filter(Boolean).join(' · '))}</small></div><button class="ib" data-act="pg:prm" data-id="${esc(f.id)}" title="${L('Retirer', 'Remove')}">${ic('x')}</button></div>`).join('')}
        ${rag && rag.embed === null ? `<p class="hint">${L('Recherche par le sens : installe un petit modèle d’embeddings dans Modèles et moteurs. Sans lui, la recherche par les mots marche.', 'Search by meaning: install a small embedding model in Models and engines. Without it, search by words works.')}</p>` : ''}`)
      + sec(L('Chercher dans les fichiers', 'Search the files'), `<form class="pg-search" data-form="psearch"><input class="in" name="q" value="${esc(J.q || '')}" placeholder="${L('ex. date de rendu', 'e.g. due date')}"><button class="btn">${ic('search')}</button></form>
        ${(J.hits || []).map((h) => `<div class="hit"><small>${esc(h.file)}</small><p>${esc(String(h.text).slice(0, 360))}</p></div>`).join('')}`)
      + sec(L('Discussions', 'Conversations'), (J.chats || []).length ? J.chats.map((c) => `<button class="mrow link" data-act="open" data-id="${esc(c.id)}"><div class="grow"><b>${esc(c.title || '…')}</b><small>${ago(c.updatedAt)}</small></div>${ic('chev')}</button>`).join('') : empty(L('Pas encore de discussion dans ce projet.', 'No conversation in this project yet.')));
  }
  async function openProject(id) {
    const J = P.projects;
    const [p, chats] = await Promise.all([api.projects.get(id), api.conv.list({ project: id }).catch(() => [])]);
    J.cur = p; J.chats = chats || []; J.hits = null; J.q = ''; again();
  }
  const savePrj = (() => { let t; return (patch) => { const J = P.projects; Object.assign(J.cur, patch); clearTimeout(t); t = setTimeout(() => api.projects.save(J.cur).then((p) => { if (p) J.cur = { ...J.cur, ...p }; J.list = null; }).catch(() => {}), 500); }; })();

  // ───────────────────────────── automations ─────────────────────────────
  const DAYN = () => V1.lang === 'fr' ? ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'] : ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  function whenText(w) {
    if (!w) return '';
    if (w.type === 'interval') return L(`Toutes les ${w.every} min`, `Every ${w.every} min`);
    if (w.type === 'once') return `${L('Le', 'On')} ${w.date} ${L('à', 'at')} ${w.at}`;
    if (w.type === 'weekly') return `${(w.days || []).map((d) => DAYN()[d]).join(', ')} ${L('à', 'at')} ${w.at}`;
    return `${L('Chaque jour à', 'Every day at')} ${w.at}`;
  }
  function auto() {
    const A = P.auto;
    if (!A.tasks) { Promise.all([api.tasks.list().catch(() => []), api.wakeups.list().catch(() => [])]).then(([t, w]) => { A.tasks = t || []; A.wake = w || []; again(); }); return head(L('Automatisations', 'Automations'), '') + empty(L('Chargement…', 'Loading…')); }
    const f = A.form;
    const form = f ? `<form class="pg-form" data-form="task">
      <label class="field">${L('Nom', 'Name')}<input class="in" name="title" required value="${esc(f.title || '')}" placeholder="${L('ex. Résumé de l’actu tech', 'e.g. Tech news digest')}"></label>
      <label class="field">${L('Ce que Fabro doit faire', 'What Fabro should do')}<textarea class="in" name="prompt" rows="3" required placeholder="${L('ex. Cherche les 5 actus tech importantes du jour et résume-les en une page.', 'e.g. Find the 5 important tech news of the day and sum them up on one page.')}">${esc(f.prompt || '')}</textarea></label>
      <div class="pg-row"><select class="in" name="type">${[['daily', L('Chaque jour', 'Every day')], ['weekly', L('Certains jours', 'Some days')], ['once', L('Une fois', 'Once')], ['interval', L('Toutes les N minutes', 'Every N minutes')]].map(([k, l]) => `<option value="${k}"${(f.type || 'daily') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
      <input class="in" type="time" name="time" value="${esc(f.time || '08:00')}"><input class="in" type="date" name="date" value="${esc(f.date || new Date(Date.now() + 864e5).toISOString().slice(0, 10))}"><input class="in" type="number" name="every" min="5" value="${esc(f.every || 60)}" style="width:90px"></div>
      <div class="pg-row days">${DAYN().map((d, i) => `<label class="chip"><input type="checkbox" name="d${i}"${(f.days || [1, 2, 3, 4, 5]).includes(i) ? ' checked' : ''}>${d}</label>`).join('')}</div>
      <div class="pg-row"><button class="btn pri">${L('Enregistrer', 'Save')}</button><button class="btn ghost" type="button" data-act="pg:tcancel">${L('Annuler', 'Cancel')}</button></div></form>` : '';
    const tasks = A.tasks.length ? A.tasks.map((t) => `<div class="mrow"><div class="grow"><b>${esc(t.title)}</b><small>${esc(whenText(t.when))}${t.lastRun ? ` · ${L('dernière fois', 'last run')} ${ago(t.lastRun)}` : ''}${t.runs && t.runs[0] && t.runs[0].error ? ' · ' + L('erreur', 'error') : ''}</small>${t.runs && t.runs[0] && t.runs[0].preview ? `<p class="prev">${esc(t.runs[0].preview.slice(0, 200))}</p>` : ''}</div>
      <button class="tog ${t.enabled ? 'on' : ''}" data-act="pg:ttog" data-id="${esc(t.id)}" aria-pressed="${!!t.enabled}"></button><button class="btn ghost" data-act="pg:trun" data-id="${esc(t.id)}">${L('Lancer', 'Run')}</button><button class="ib" data-act="pg:tdel" data-id="${esc(t.id)}">${ic('trash')}</button></div>`).join('')
      : f ? '' : empty(L('Aucune tâche. Tu peux aussi demander dans une discussion : « chaque lundi à 8 h, fais-moi un point sur… ».', 'No task. You can also ask in a conversation: “every Monday at 8, give me an update on…”.'));
    const wk = (A.wake || []).length ? sec(L('Rappels de l’IA', 'The AI’s reminders'), A.wake.map((w) => `<div class="mrow"><div class="grow"><b>${esc(w.note || w.title || w.reason || L('Rappel', 'Reminder'))}</b><small>${w.at ? new Date(w.at).toLocaleString(V1.lang) : esc(w.when || '')}</small></div><button class="ib" data-act="pg:wdel" data-id="${esc(w.id)}">${ic('x')}</button></div>`).join('')) : '';
    return head(L('Automatisations', 'Automations'), L('Des demandes que Fabro fait tout seul, à l’heure dite. Fabro doit rester ouvert (il peut tourner en fond).', 'Requests Fabro runs by itself, on time. Fabro must stay open (it can run in the background).'), f ? '' : `<button class="btn pri" data-act="pg:tnew">${ic('plus')}${L('Nouvelle tâche', 'New task')}</button>`)
      + form + sec(L('Tâches planifiées', 'Scheduled tasks'), tasks) + wk;
  }

  // ───────────────────────────── memory ─────────────────────────────
  function memory() {
    const Y = P.memory;
    if (!Y.ready) { Promise.all([api.memory.list().catch(() => []), api.notebook.list().catch(() => []), api.knowledge.list().catch(() => []), api.guides.list().catch(() => [])]).then(([m, n, k, g]) => { Object.assign(Y, { mem: m || [], note: n || [], kb: k || [], guides: g || [], ready: true }); again(); }); return head(L('Mémoire', 'Memory'), '') + empty(L('Chargement…', 'Loading…')); }
    const tab = Y.tab || 'mem';
    const tabs = `<div class="tabs">${[['mem', L('Ce que Fabro sait de toi', 'What Fabro knows about you')], ['note', L('Carnet de l’IA', 'The AI’s notebook')], ['kb', L('Bases de connaissances', 'Knowledge bases')], ['guides', L('Guides', 'Guides')]].map(([k, l]) => `<button data-act="pg:ytab" data-v="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const item = (kind, x) => `<div class="mrow"><div class="grow">${Y.edit === kind + x.id ? `<textarea class="in" rows="2" data-yedit="${kind}" data-id="${esc(x.id)}">${esc(x.text || x.content || '')}</textarea>` : `<p>${esc(x.text || x.content || x.note || '')}</p><small>${ago(x.created || x.updated || x.at)}</small>`}</div>
      ${Y.edit === kind + x.id ? `<button class="btn" data-act="pg:ysave" data-kind="${kind}" data-id="${esc(x.id)}">${L('Enregistrer', 'Save')}</button>` : `<button class="ib" data-act="pg:yedit" data-kind="${kind}" data-id="${esc(x.id)}">${ic('pen')}</button>`}<button class="ib" data-act="pg:ydel" data-kind="${kind}" data-id="${esc(x.id)}">${ic('trash')}</button></div>`;
    let body = '';
    if (tab === 'mem') body = `<form class="pg-search" data-form="madd"><input class="in" name="t" placeholder="${L('Ajoute quelque chose à retenir, ex. « Je suis en terminale STI2D »', 'Add something to remember, e.g. “I work as a nurse”')}"><button class="btn">${ic('plus')}</button></form>` + (Y.mem.length ? Y.mem.map((x) => item('mem', x)).join('') : empty(L('Fabro n’a encore rien retenu.', 'Fabro hasn’t remembered anything yet.')));
    if (tab === 'note') body = `<p class="hint">${L('Comment tu veux que l’IA travaille : elle l’écrit elle-même quand tu le dis (« arrête de me demander confirmation »…).', 'How you want the AI to work: it writes this itself when you say so (“stop asking me to confirm”…).')}</p>` + (Y.note.length ? Y.note.map((x) => item('note', x)).join('') : empty(L('Carnet vide.', 'Empty notebook.')));
    if (tab === 'kb') body = Y.kbOpen ? `<button class="chip" data-act="pg:kbback">${ic('back')}${L('Bases', 'Bases')}</button><textarea class="in mono kbtext" rows="24" data-kb="${esc(Y.kbOpen.id)}" ${Y.kbOpen.builtin ? 'readonly' : ''}>${esc(Y.kbOpen.text)}</textarea>${Y.kbOpen.builtin ? `<p class="hint">${L('Base intégrée : lecture seule.', 'Built-in base: read only.')}</p>` : `<div class="pg-row"><button class="btn pri" data-act="pg:kbsave">${L('Enregistrer', 'Save')}</button><button class="btn ghost" data-act="pg:kbdel">${L('Supprimer', 'Delete')}</button></div>`}`
      : `<p class="hint">${L('Des guides que l’IA écrit avec ton accord, puis lit niveau par niveau. Tu peux les lire, les corriger, les supprimer.', 'Guides the AI writes with your yes, then reads level by level. You can read, fix and delete them.')} <a href="https://fabro.ufstudios.eu/labs-knowledge.html">${L('Comment ça marche', 'How it works')}</a></p>` + (Y.kb.length ? Y.kb.map((b) => `<button class="mrow link" data-act="pg:kbopen" data-id="${esc(b.id)}"><div class="grow"><b>${esc(b.title)}</b><small>${esc(b.when || '')} · ${b.entries} ${L('entrées', 'entries')}${b.builtin ? ' · ' + L('intégrée', 'built in') : ''}</small></div>${ic('chev')}</button>`).join('') : empty(L('Aucune base pour l’instant.', 'No base yet.')));
    if (tab === 'guides') body = `<p class="hint">${L('Les guides de méthode que l’IA lit avant de fabriquer une page, un document ou des diapos.', 'The method guides the AI reads before making a page, a document or slides.')}</p><div class="glist">${Y.guides.slice(0, 200).map((g) => `<div class="mrow"><div class="grow"><b>${esc(g.title || g.name)}</b><small>${esc(g.when || g.name || '')}</small></div>${g.builtin === false ? `<span class="pill">${L('perso', 'yours')}</span>` : ''}</div>`).join('')}</div>`;
    return head(L('Mémoire', 'Memory'), L('Ce que Fabro retient, et ce qu’il a appris à faire. Tout reste sur ton ordinateur.', 'What Fabro remembers, and what it learned to do. Everything stays on your computer.'),
      tab === 'mem' && Y.mem.length ? `<button class="btn ghost" data-act="pg:yclear">${L('Tout oublier', 'Forget everything')}</button>` : '') + tabs + body;
  }

  // ───────────────────────────── wiring ─────────────────────────────
  function after(v) {
    if (v === 'library') { loadThumbs(); const q = $('[data-lib-q]', box); if (q) q.addEventListener('input', () => { P.library.q = q.value; clearTimeout(q._t); q._t = setTimeout(() => { again(); const n = $('[data-lib-q]', box); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); }); }
    if (v === 'models') {
      const s = $('[data-set-arena]', box); if (s) s.addEventListener('change', () => { P.models.arenaModel = s.value; P.models.arenaLive = null; again(); });
      const f = $('[data-pick="ik"]', box); if (f) f.addEventListener('change', async () => { const p = api.files.pathOf(f.files[0]); if (!p) return; try { P.models.eng = await api.engines.setBin('ik_llama', p, ''); again(); } catch (e) { V1.toast(String(e.message || e), 'err'); } });
    }
    if (v === 'projects' && P.projects.cur) {
      for (const el of $$('[data-pfield]', box)) el.addEventListener('input', () => savePrj({ [el.dataset.pfield]: el.value }));
      const dz = $('[data-pdrop]', box);
      if (dz) {
        dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('on'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('on'));
        dz.addEventListener('drop', async (e) => { e.preventDefault(); dz.classList.remove('on'); const paths = [...(e.dataTransfer.files || [])].map((x) => api.projects.pathOf(x)).filter(Boolean); if (paths.length) { V1.toast(L('Lecture des fichiers…', 'Reading the files…')); P.projects.cur = await api.projects.addFiles(P.projects.cur.id, paths).catch((er) => { V1.toast(String(er.message || er), 'err'); return P.projects.cur; }); again(); } });
      }
    }
  }
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-form]'); if (!f || !box || !box.contains(f)) return;
    e.preventDefault(); const d = Object.fromEntries(new FormData(f));
    if (f.dataset.form === 'hf') { const M = P.models; M.q = d.q; M.searching = true; M.files = null; again(); try { M.results = (await api.models.search(d.q)) || []; } catch (er) { M.results = []; V1.toast(String(er.message || er), 'err'); } M.searching = false; again(); }
    if (f.dataset.form === 'psearch') { const J = P.projects; J.q = d.q; try { const r = await api.projects.search(J.cur.id, d.q); J.hits = (r && (r.results || r)) || []; } catch { J.hits = []; } again(); }
    if (f.dataset.form === 'madd' && d.t.trim()) { await api.memory.add(d.t.trim()); P.memory.ready = false; again(); }
    if (f.dataset.form === 'task') {
      const days = DAYN().map((_, i) => (d['d' + i] ? i : null)).filter((x) => x != null);
      const dayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
      const when = { type: d.type, time: d.time, date: d.date, every_minutes: +d.every, days: days.map((i) => dayKeys[i]) };
      try { await api.tasks.create({ title: d.title, prompt: d.prompt, when }); P.auto.form = null; P.auto.tasks = null; again(); V1.toast(L('Tâche enregistrée', 'Task saved')); } catch (er) { V1.toast(String(er.message || er), 'err'); }
    }
  });
  const act = {
    async use(el) { await V1.saveSettings({ selectedModel: { backend: 'local', id: el.dataset.id } }); V1.renderSide(); again(); },
    async big(el) { await V1.saveSettings({ v1: { ...(V1.S.settings.v1 || {}), bigModel: { backend: 'local', id: el.dataset.id } } }); again(); },
    async mdel(el) { if (!confirm(L('Supprimer ce modèle de l’ordinateur ?', 'Delete this model from the computer?'))) return; await api.models.delete(el.dataset.id).catch((e) => V1.toast(String(e.message || e), 'err')); P.models.ready = false; await V1.refreshModels(); again(); },
    async dl(el) { const m = ((P.models.cat && P.models.cat.items) || []).find((x) => x.id === el.dataset.id); if (!m) return; try { await api.models.download({ repo: m.repo, catalogId: m.id }); V1.toast(L('Téléchargement lancé', 'Download started')); } catch (e) { V1.toast(String(e.message || e), 'err'); } P.models.ready = false; again(); },
    async dlfile(el) { try { await api.models.download({ repo: el.dataset.repo, file: el.dataset.file }); V1.toast(L('Téléchargement lancé', 'Download started')); } catch (e) { V1.toast(String(e.message || e), 'err'); } P.models.ready = false; again(); },
    async files(el) { const M = P.models; M.files = { repo: el.dataset.repo, list: [] }; again(); try { const r = await api.models.files(el.dataset.repo); M.files.list = Array.isArray(r) ? r : (r && r.files) || []; } catch (e) { M.files.error = String(e.message || e); } again(); },
    async dlpause(el) { await api.models.pause(el.dataset.id).catch(() => {}); P.models.ready = false; again(); },
    async dlresume(el) { await api.models.resume(el.dataset.id).catch(() => {}); P.models.ready = false; again(); },
    async dlcancel(el) { await api.models.cancel(el.dataset.id).catch(() => {}); P.models.ready = false; again(); },
    allcat() { P.models.allCat = !P.models.allCat; again(); },
    async einstall(el) {
      const id = el.dataset.id;
      if (id === 'strata' && !confirm(L('Strata est un projet tiers (licence MIT) qui n’a pas eu d’audit de sécurité externe. Fabro va lancer son script d’installation officiel depuis GitHub. Continuer ?', 'Strata is a third-party project (MIT licence) with no external security audit. Fabro will run its official install script from GitHub. Continue?'))) return;
      P.models.installing = { ...(P.models.installing || {}), [id]: 0 }; again();
      try { P.models.eng = await api.engines.install(id); V1.toast(L('Moteur installé', 'Engine installed')); } catch (e) { V1.toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'err'); }
      delete P.models.installing[id]; again();
    },
    async etog(el) { const on = el.getAttribute('aria-pressed') !== 'true'; P.models.eng = await api.engines.toggle(el.dataset.id, on); V1.S.settings = await api.settings.get(); again(); },
    async strataStart() { try { await api.engines.strataStart(); V1.toast(L('Strata démarre dans sa fenêtre. Il peut télécharger son modèle la première fois.', 'Strata starts in its own window. It may download its model the first time.')); } catch (e) { V1.toast(String(e.message || e), 'err'); } setTimeout(() => { P.models.ready = false; again(); }, 8000); },
    async strataBig() { await V1.saveSettings({ v1: { ...(V1.S.settings.v1 || {}), bigModel: { backend: 'provider', provider: 'strata', model: 'strata' } } }); V1.toast(L('Strata sera le gros modèle.', 'Strata will be the big model.')); },
    async arena(el) { const M = P.models; M.arenaModel = el.dataset.id; M.arenaRun = true; M.arenaLive = { model: el.dataset.id, results: [] }; M.arenaStep = ''; again(); try { await api.engines.compete(el.dataset.id); } catch (e) { V1.toast(String(e.message || e), 'err'); } M.arenaRun = false; M.arenaLive = null; M.eng = await api.engines.status().catch(() => M.eng); again(); },
    async arenaStop() { await api.engines.cancel(); },
    async lupdate() { V1.toast(L('Recherche…', 'Checking…')); try { await api.engine.update(); } catch (e) { V1.toast(String(e.message || e), 'err'); } P.models.ready = false; again(); },
    async lreinstall() { if (!confirm(L('Réinstaller llama.cpp ?', 'Reinstall llama.cpp?'))) return; try { await api.engine.reinstall(); } catch (e) { V1.toast(String(e.message || e), 'err'); } P.models.ready = false; again(); },
    async llogs() { const l = await api.engine.logs().catch(() => []); V1.sheet(`${V1.head(L('Journal de llama.cpp', 'llama.cpp log'))}<pre class="logs">${esc((Array.isArray(l) ? l : String(l || '').split('\n')).slice(-300).join('\n'))}</pre>`, 'wide'); },
    lf(el) { P.library.f = el.dataset.v; again(); },
    av(el) { openArtifact(el.dataset.id, +el.dataset.v); },
    export(el) { exportArt(el.dataset.id, +el.dataset.v, el.dataset.fmt); },
    async adel(el) { if (!confirm(L('Supprimer cet artefact et ses versions ?', 'Delete this artifact and its versions?'))) return; await api.artifacts.delete(el.dataset.id); V1.sheet(''); P.library.list = null; again(); },
    async pnew() { const name = prompt(L('Nom du projet', 'Project name')); if (!name) return; const p = await api.projects.save({ name: name.slice(0, 80), description: '', instructions: '' }); P.projects.list = null; openProject(p.id); },
    popen(el) { openProject(el.dataset.id); },
    pback() { P.projects.cur = null; P.projects.list = null; again(); },
    async pdel(el) { if (!confirm(L('Supprimer ce projet et ses fichiers indexés ? Les discussions restent.', 'Delete this project and its indexed files? Conversations stay.'))) return; await api.projects.delete(el.dataset.id); P.projects.cur = null; P.projects.list = null; again(); },
    async padd(el) { P.projects.cur = await api.projects.addFiles(el.dataset.id, []).catch(() => P.projects.cur); again(); },
    async prm(el) { P.projects.cur = await api.projects.removeFile(P.projects.cur.id, el.dataset.id).catch(() => P.projects.cur) || P.projects.cur; openProject(P.projects.cur.id); },
    pchat(el) { V1.newChatIn(el.dataset.id); },
    tnew() { P.auto.form = {}; again(); },
    tcancel() { P.auto.form = null; again(); },
    async ttog(el) { const t = P.auto.tasks.find((x) => x.id === el.dataset.id); await api.tasks.update(el.dataset.id, { enabled: !(t && t.enabled) }); P.auto.tasks = null; again(); },
    async trun(el) { await api.tasks.run(el.dataset.id); V1.toast(L('Lancée : le résultat arrive dans une discussion.', 'Started: the result arrives in a conversation.')); },
    async tdel(el) { if (!confirm(L('Supprimer cette tâche ?', 'Delete this task?'))) return; await api.tasks.remove(el.dataset.id); P.auto.tasks = null; again(); },
    async wdel(el) { await api.wakeups.cancel(el.dataset.id); P.auto.tasks = null; again(); },
    ytab(el) { P.memory.tab = el.dataset.v; P.memory.kbOpen = null; again(); },
    yedit(el) { P.memory.edit = el.dataset.kind + el.dataset.id; again(); },
    async ysave(el) { const ta = $(`[data-yedit="${el.dataset.kind}"][data-id="${CSS.escape(el.dataset.id)}"]`, box); if (!ta) return; if (el.dataset.kind === 'mem') await api.memory.update(el.dataset.id, ta.value); else await api.notebook.update(el.dataset.id, { text: ta.value }); P.memory.edit = null; P.memory.ready = false; again(); },
    async ydel(el) { if (el.dataset.kind === 'mem') await api.memory.delete(el.dataset.id); else await api.notebook.delete(el.dataset.id); P.memory.ready = false; again(); },
    async yclear() { if (!confirm(L('Tout oublier ? Fabro ne se souviendra plus de rien sur toi.', 'Forget everything? Fabro won’t remember anything about you.'))) return; await api.memory.clear(); P.memory.ready = false; again(); },
    async kbopen(el) { const b = await api.knowledge.get(el.dataset.id); P.memory.kbOpen = b; again(); },
    kbback() { P.memory.kbOpen = null; again(); },
    async kbsave() { const ta = $('[data-kb]', box); try { await api.knowledge.save(ta.dataset.kb, ta.value); V1.toast(L('Enregistré', 'Saved')); } catch (e) { V1.toast(String(e.message || e), 'err'); } },
    async kbdel() { if (!confirm(L('Supprimer cette base ?', 'Delete this base?'))) return; await api.knowledge.delete(P.memory.kbOpen.id); P.memory.kbOpen = null; P.memory.ready = false; again(); },
  };
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act^="pg:"]'); if (!el) return;
    const f = act[el.dataset.act.slice(3)]; if (f) { e.preventDefault(); f(el); }
  });
  // other windows / the AI changed something: refresh the open page
  if (window.api && api.on) {
    api.on('wakeups:changed', () => { P.auto.tasks = null; if (view === 'auto') again(); });
    api.on('chat:event', (ev) => { if (ev && ev.type === 'done') { P.library.list = null; P.memory.ready = false; } });
  }
  return { render, PAGES, openArtifact, reset: (v) => { if (P[v]) for (const k of Object.keys(P[v])) delete P[v][k]; } };
})();
