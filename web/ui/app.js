// Fabro 0.3 — interface. Vanilla JS, one file per big area later; kept in one place while it settles.
/* global fabro, ICON_DATA, marked, DOMPurify */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ALIAS = { paint: 'brush', clock: 'calendar', doc: 'file', grip: 'dots', left: 'back', menu: 'dots', 'eye-off': 'eye', dot: 'pending' };
  const icon = (n) => { const d = ICON_DATA[n] || ICON_DATA[ALIAS[n]]; return d ? `<svg class="i" viewBox="${d[0]}">${d[1]}</svg>` : ''; };
  const mico = (k, cls = '') => /^[xos]:/.test(String(k)) ? `<span class="mico gen ${cls}">${icon('cpu')}</span>` : `<span class="mico ${cls}"><img src="ui/models/${k}.png" alt=""></span>`;
  const win = window.__TAURI__ && window.__TAURI__.window ? window.__TAURI__.window.getCurrentWindow() : null;

  const S = {
    account: null, accounts: [], presets: null, models: [], settings: {},
    sb: localStorage.getItem('fabro.sb') || 'full', view: 'home', conv: null, convs: [], projects: [],
    model: localStorage.getItem('fabro.model') || 'chat', mode: 'chat', ephemeral: false, streaming: null, dl: {},
  };
  const save = () => { localStorage.setItem('fabro.sb', S.sb); localStorage.setItem('fabro.model', S.model); };
  const preset = (k) => S.presets.models.find((m) => m.key === k) || (S.others || []).find((m) => m.key === k) || S.presets.models[1];

  // ── Window chrome ─────────────────────────────────────────────────────────
  const WCTL = `<span data-w="min" title="Réduire"><svg viewBox="0 0 10 10"><path d="M0 5h10"/></svg></span><span data-w="max" title="Agrandir"><svg viewBox="0 0 10 10"><rect x=".5" y=".5" width="9" height="9"/></svg></span><span data-w="close" title="Fermer"><svg viewBox="0 0 10 10"><path d="M0 0l10 10M10 0 0 10"/></svg></span>`;
  const GL = { close: 'M1 1l6 6M7 1 1 7', min: 'M1 4h6', max: 'M4 1v6M1 4h6' };
  const LIGHTS = `<div class="lights">${[['close', 'Fermer'], ['min', 'Réduire'], ['max', 'Agrandir']].map(([k, t]) => `<span data-w="${k}" title="${t}"><svg viewBox="0 0 8 8"><path d="${GL[k]}"/></svg></span>`).join('')}</div>`;
  const MAC = /Mac/.test(navigator.platform), G = window.Glass;
  const key = (k) => (MAC ? '⌘ ' : 'Ctrl ') + k;
  // Window buttons: like the system by default; the Mac ones can be chosen on Windows too (Apparence).
  const macButtons = () => { const v = S.settings.winButtons || 'auto'; return v === 'mac' || (v === 'auto' && MAC); };

  // Couleur du modèle actif = accent de l'interface (remplissages assez foncés pour du texte blanc, AA).
  const MCOL = { chaton: ['#b85f25', '#9a4c1a', '#e6925a'], chat: ['#4a66a0', '#34508a', '#86a0d8'], guepard: ['#946612', '#7a530c', '#e0b25a'], lion: ['#9a5231', '#7f4126', '#d08a66'] };
  function mcolor(k) { const c = MCOL[k] || MCOL.chat; return `--m:${c[0]};--m-text:${c[1]};--m-soft:${c[0]}1f;--m-dark:${c[2]};--m-dark-text:${c[2]}`; }
  // The window is built once; each part is then repainted only when its content changes, so scroll positions,
  // hover states and running animations survive a click.
  const put = (el, html) => { if (el.__h !== html) { el.__h = html; el.innerHTML = html; } };
  let where = '';
  function render() {
    const root = $('#app'); let w = $('.win', root);
    if (!w) { root.innerHTML = '<div class="win"><aside class="side"><div class="tb-l" data-tauri-drag-region></div><div class="side-in"></div></aside><main class="sheet" id="sheet"></main><div class="tb-r" data-tauri-drag-region></div></div>'; w = $('.win', root); }
    const here = S.view + ':' + (S.conv ? S.conv.id : ''); if (where !== here) { where = here; $$('.win > .pop, .win > .scrim, .win > .art-over').forEach((x) => x.remove()); }
    w.dataset.sb = S.sb; w.toggleAttribute('data-gen', !!S.streaming);
    paintSide(); paintBar(); renderView();
    if (window.FabroPeek) window.FabroPeek.attach();
  }
  function paintBar() {
    const el = $('.tb-r'); if (!el) return; const hid = S.sb === 'hidden', mac = macButtons();
    put(el, `${hid && mac ? LIGHTS : ''}${hid ? `<div class="cap"><button class="ib" data-act="sb-full" title="Afficher la barre (${key('B')})">${icon('panel')}</button><button class="ib" data-act="new" title="Nouveau chat (${key('N')})">${icon('edit')}</button></div>` : ''}
        <span class="crumb" data-tauri-drag-region>${crumb()}</span><span class="sp" data-tauri-drag-region></span>
        <div class="cap">${S.view === 'home' ? `<button class="eph ${S.ephemeral ? 'on' : ''}" data-act="eph" title="Rien n'est écrit sur le disque, la mémoire n'est pas mise à jour">${icon('eyeOff')}Éphémère</button>` : ''}
        ${S.view === 'chat' && S.conv && !S.conv.ephemeral ? `<button class="ib" data-act="conv-menu" title="Plus">${icon('dots')}</button>` : ''}
        <button class="ib" data-act="peek" title="Panneau d'aperçu et navigateur">${icon('layers')}</button></div>
        ${mac ? '<span style="width:12px"></span>' : `<div class="wctl">${WCTL}</div>`}`);
    if (G) G.scan();
  }
  function paintSide() {
    const w = $('.win'); if (!w) return;
    put($('.tb-l', w), `${macButtons() ? LIGHTS : ''}${S.sb === 'rail' ? `<button class="ib" data-act="sb-full" title="Déployer la barre">${icon('panel')}</button>`
      : `<div class="brand" data-tauri-drag-region>${macButtons() ? '' : '<img class="logo" src="ui/logo.png" alt="">'}<span>Fabro</span></div><button class="ib collapse" data-act="sb-hide" title="Masquer la barre (${key('B')})">${icon('panel')}</button>`}`);
    const box = $('.side-in', w), list = $('.convs', box), top = list ? list.scrollTop : 0; put(box, side());
    const now = $('.convs', box); if (now && now !== list) now.scrollTop = top;
  }
  function crumb() {
    if (S.view === 'chat' && S.conv) return esc(S.conv.title || 'Nouveau chat') + (S.conv.ephemeral ? '<small>Éphémère</small>' : '');
    return { settings: 'Réglages', chats: 'Chats', projects: 'Projets', artifacts: 'Artefacts', mods: 'Mods' }[S.view] || '';
  }
  // Pinned first, then by age, like Notes or Messages. A conversation waiting for "Annuler" after a delete is hidden.
  function grouped(list, max) {
    const d0 = new Date().setHours(0, 0, 0, 0), D = 864e5, hidden = window.FabroConvMenu ? window.FabroConvMenu.hidden : new Set();
    const l = list.filter((c) => !hidden.has(c.id)).slice(0, max), g = [['Épinglés', l.filter((c) => c.pinned)]];
    const rest = l.filter((c) => !c.pinned); let hi = Infinity;
    for (const [t, lo] of [['Aujourd\'hui', d0], ['Hier', d0 - D], ['7 derniers jours', d0 - 7 * D], ['30 derniers jours', d0 - 30 * D], ['Plus ancien', -Infinity]]) { const top = hi; g.push([t, rest.filter((c) => (c.updatedAt || 0) >= lo && (c.updatedAt || 0) < top)]); hi = lo; }
    return g.filter((x) => x[1].length);
  }
  function side() {
    const r = (id, ic, label) => `<button class="row tip ${S.view === id ? 'on' : ''}" data-go="${id}" data-tip="${label}">${icon(ic)}<span>${label}</span></button>`;
    const row = (c) => `<button class="row conv ${S.conv && S.conv.id === c.id ? 'on' : ''}" data-conv="${c.id}" title="${esc(c.title || '')}">${c.model && MCOL[c.model] ? `<img class="cm" src="ui/models/${c.model}.png" alt="">` : ''}<span class="t">${esc(c.title || 'Sans titre')}</span>${S.streaming === c.id ? '<span class="run" title="En cours"></span>' : ''}<span class="more" data-act="conv-menu" data-id="${c.id}" title="Plus">${icon('dots')}</span></button>`;
    const convs = grouped(S.convs, 150).map(([t, l]) => `<div class="sec-h">${t}</div>${l.map(row).join('')}`).join('') + (S.convs.length > 150 ? '<button class="row" data-go="chats"><span>Tous les chats</span></button>' : '');
    const a = S.account || { name: '?' };
    return `<div class="toprow"><button class="newchat tip" data-act="new" data-tip="Nouveau chat"><span class="plus">${icon('plus')}</span><span>Nouveau chat</span><span class="k">${key('N')}</span></button><button class="ib tip" data-act="spot" title="Rechercher (${key('K')})">${icon('search')}</button></div>
      <div class="nav-g">${r('chats', 'chat', 'Chats')}${r('projects', 'folder', 'Projets')}${r('artifacts', 'layers', 'Artefacts')}${r('mods', 'puzzle', 'Mods')}${window.FabroModAPI ? window.FabroModAPI.panels().map((p) => r('mod:' + p.id, p.icon, esc(p.title))).join('') : ''}</div>
      <div class="convs">${convs}</div>
      <div class="bottom"><button class="acct" data-act="acct"><span class="av">${esc(a.name[0] || '?').toUpperCase()}</span><span class="nm">${esc(a.name)}<small>${a.hasPassword ? 'Compte local protégé' : 'Compte local'}</small></span>${icon('down')}</button></div>`;
  }

  // ── Views ─────────────────────────────────────────────────────────────────
  function renderView() {
    const el = $('#sheet'), w = $('.win'); if (w) for (const p of mcolor(S.model).split(';')) { const i = p.indexOf(':'); w.style.setProperty(p.slice(0, i), p.slice(i + 1)); }
    if (G) setTimeout(G.scan);
    if (S.view === 'home') return home(el);
    if (S.view === 'chat') return chat(el);
    if (S.view === 'settings') return settings(el);
    if (S.view === 'chats' || S.view === 'search') return chatsView(el);
    if (S.view === 'projects') return window.FabroProjects.view(el, projCtx());
    if (S.view === 'artifacts') return window.FabroArtifacts.view(el, { S, esc, icon, dialog, renderView, notice });
    if (S.view === 'mods') return modsView(el);
    if (String(S.view).startsWith('mod:') && window.FabroModAPI) return window.FabroModAPI.renderPanel(S.view.slice(4), el);
  }
  function simple(el, title, body) { el.innerHTML = `<div class="content"><div class="col" style="padding-top:28px"><h3 style="margin:0 0 12px;font-size:20px">${title}</h3><div class="list">${body}</div></div></div>`; }

  const CBD = { radius: 16, show: { plus: true, mode: true, model: true, mic: true, eph: false, tokens: false }, enter: 'send', maxRows: 12 };
  const cbs = () => { const c = { ...CBD, ...(S.settings.chatbar || {}) }; c.show = { ...CBD.show, ...(c.show || {}) }; return c; };
  function composer(rows, placeholder, c = cbs(), demo = false) {
    const p = preset(S.model);
    const busy = !demo && S.streaming && S.conv && S.streaming === S.conv.id;
    const sh = c.show;
    return `<div class="composer" style="--cb-r:${c.radius}px">${demo ? '' : filesHtml()}<textarea ${demo ? 'disabled' : 'id="input"'} rows="${rows}" placeholder="${esc(c.placeholder || placeholder)}"></textarea>
      <div class="cbar">${sh.plus ? `<button class="ib" ${demo ? 'disabled' : 'data-act="attach"'} title="Joindre un fichier (PDF, Word, Excel, texte…)">${icon('plus')}</button>` : ''}
      ${sh.mode ? `<button class="chip" data-act="mode-menu">${{ chat: 'Chat', basic: 'Agent Basic', ultra: 'Agent Ultra' }[S.mode]}${icon('down')}</button>` : ''}
      ${sh.eph ? `<button class="chip ${S.ephemeral ? 'on' : ''}" data-act="eph" title="Éphémère">${icon('eye-off') || icon('lock')}</button>` : ''}
      <span class="sp"></span>${sh.tokens ? '<span class="tokc">0 / ' + Math.round((p.ctx || 8192) / 1024) + 'k</span>' : ''}
      ${sh.model ? `<button class="chip" data-act="model-menu">${mico(p.key)}${esc(p.name)}${icon('down')}</button>` : ''}
      ${sh.mic ? `<button class="ib mic ${!demo && window.FabroDictate && window.FabroDictate.active() ? 'rec' : ''}" ${demo ? 'disabled' : 'data-act="dictate"'} title="Dicter (la voix reste sur ton ordinateur)">${icon('mic')}</button>` : ''}
      <button class="send ${busy ? '' : 'off'}" ${demo ? '' : 'id="send"'} data-act="${busy ? 'stop' : 'send'}" title="${busy ? 'Arrêter' : 'Envoyer'}">${icon(busy ? 'stop' : 'up')}</button></div></div>`;
  }
  // Attached files, shown as chips above the text until the message is sent.
  S.files = []; S.drafts = {};
  function filesHtml() {
    if (!S.files.length) return '';
    return `<div class="files">${S.files.map((f, i) => `<span class="fchip ${f.busy ? 'busy' : ''}">${icon('file') || icon('doc')}<span>${esc(f.name)}</span><small>${f.busy ? 'lecture…' : Math.max(1, Math.round(f.text.length / 1000)) + 'k car.'}</small>${f.busy ? '' : `<button class="x" data-act="unattach" data-i="${i}" title="Retirer">×</button>`}</span>`).join('')}</div>`;
  }
  function paintFiles() { const c = $('.composer'); if (!c) return; const old = c.querySelector('.files'); const h = filesHtml(); if (old) old.outerHTML = h || ''; else if (h) c.insertAdjacentHTML('afterbegin', h); const b = $('#send'); if (b && b.dataset.act === 'send') b.classList.toggle('off', !(($('#input') || {}).value || '').trim() && !S.files.some((f) => !f.busy)); }
  async function addFiles(list) {
    for (const file of list) {
      const entry = { name: file.name, text: '', busy: true }; S.files.push(entry); paintFiles();
      try { const r = await window.FabroAttach.read(file); Object.assign(entry, r, { busy: false }); }
      catch (e) { S.files.splice(S.files.indexOf(entry), 1); notice(e.message || String(e)); }
      paintFiles();
    }
  }
  // Dictation: click to talk, click again to write what was said in the chat bar.
  async function dictate(btn) {
    const D = window.FabroDictate;
    if (!D.active()) {
      try { await D.start(); } catch (e) { notice(/denied|NotAllowed|Permission/i.test(String(e && (e.name + e.message))) ? 'Micro refusé. Autorise-le dans les réglages du système.' : 'Micro indisponible : ' + (e.message || e)); return; }
      btn.classList.add('rec'); btn.title = 'Arrêter et écrire';
      const tick = () => { if (!D.active()) { btn.style.removeProperty('--lv'); return; } btn.style.setProperty('--lv', Math.min(1, D.level() * 4).toFixed(2)); requestAnimationFrame(tick); }; tick();
      return;
    }
    btn.classList.remove('rec'); btn.classList.add('busy'); btn.title = 'Transcription…';
    let shown = false, iv = 0;
    try {
      const text = await D.stop(S.settings.voiceLang || 'fr', () => { shown = true; iv = setInterval(() => { const p = D.progress(); if (p != null) btn.title = `Modèle de voix : ${Math.round(p * 100)} %`; }, 400); notice('Premier essai : je télécharge le modèle de voix (environ 80 Mo), une seule fois.'); });
      if (!text) { notice('Je n\'ai rien entendu.'); return; }
      const ta = $('#input'); if (ta) { ta.value = (ta.value ? ta.value.replace(/\s*$/, ' ') : '') + text; ta.dispatchEvent(new Event('input')); ta.focus(); }
    } catch (e) { notice('Dictée : ' + (e.message || e)); }
    finally { clearInterval(iv); btn.classList.remove('busy'); btn.title = 'Dicter (la voix reste sur ton ordinateur)'; void shown; }
  }
  window.FabroAddFiles = addFiles;
  window.FabroChatbar = { preview: (c) => composer(2, 'Demande ce que tu veux…', { ...CBD, ...c, show: { ...CBD.show, ...(c.show || {}) } }, true) };

  function stModel() {
    const p = preset(S.model), st = (S.models || []).find((m) => m.key === p.key) || (S.others || []).find((m) => m.key === p.key);
    const ok = st && (st.installed || /^[xos]:/.test(String(p.key)));
    return `<i class="dot ${ok ? 'ok' : ''}"></i>${!S.models || !S.models.length ? 'Vérification…' : ok ? 'Prêt' : 'À installer'} · ${esc(p.name)}${st && st.tokS ? ` · ~${st.tokS} tok/s` : ''}`;
  }
  async function home(el) {
    const p = preset(S.model);
    const quick = [['basic', 'search', 'Recherche approfondie', 'Agent Basic lit les pages et cite ses sources.'], ['ultra', 'sparkle', 'Rapport complet', 'Agent Ultra travaille jusqu\'à 30 min, tu peux fermer.'], ['chat', 'doc', 'Résumer un fichier', 'Glisse un PDF, un Word ou un tableur.'], ['task', 'clock', 'Tâche automatique', 'Une demande que Fabro refait seul chaque jour.']];
    el.innerHTML = `<div class="content"><div class="col start">
      <div class="who rise"><span class="portrait">${mico(p.key, 'xl')}<canvas class="px-ring" width="128" height="128"></canvas></span><div><h1 id="phrase">&nbsp;</h1><p id="phrase-sub">${esc(p.name)} · sur ton ordinateur</p></div></div>
      ${S.project ? (() => { const pj = S.projects.find((x) => x.id === S.project); return pj ? `<div class="pj-tag rise">${icon('folder')}<span>Nouveau chat dans <b>${esc(pj.name)}</b></span><button class="x" data-act="pj-clear" title="Hors projet">×</button></div>` : ''; })() : ''}
      <div class="rise" style="--d:1">${composer(3, 'Demande ce que tu veux…')}</div>
      <div class="status-row rise" style="--d:2"><span class="stc" id="st-model">${stModel()}</span>
        <span class="stc">${icon('cpu')}${esc((S.specs && S.specs.accel) || 'CPU')}</span><span class="stc" id="st-tasks">${icon('clock')}<span>—</span></span><span class="stc" id="st-mem">${icon('brain')}<span>—</span></span></div>
      <div class="hgrid">
        <section class="rise" style="--d:3"><h6>Reprendre</h6><div class="resume">${S.convs.slice(0, 4).map((c) => `<button data-conv="${c.id}">${c.running ? '<i class="dot run"></i>' : ''}<span>${esc(c.title)}</span><small>${ago(c.updatedAt)}</small></button>`).join('') || '<span class="empty">Tes chats apparaîtront ici.</span>'}</div></section>
        <section class="rise" style="--d:4"><h6>Planifié</h6><div class="resume" id="h-tasks"><span class="empty">Aucune tâche. <button class="lnk" data-act="new-task">En créer une</button></span></div></section>
      </div>
      <section class="rise" style="--d:5"><h6>Démarrer avec</h6><div class="quick">${quick.map(([m, i, t, d]) => `<button data-quick="${m}"><span class="qi q-${m}">${icon(i) || icon('dot')}</span><b>${t}</b><small>${d}</small></button>`).join('')}</div></section>
      <div class="foot-hint rise" style="--d:6">Tout tourne sur ton ordinateur. Rien ne part en ligne sans toi.</div></div></div>`;
    fabro.invoke('tasks:list').then((l) => {
      const h = $('#h-tasks'), c = $('#st-tasks span'); if (c) c.textContent = l.length ? `${l.length} tâche${l.length > 1 ? 's' : ''}` : 'Aucune tâche';
      if (h && l.length) h.innerHTML = l.slice(0, 4).map((t) => `<button data-act="tasks"><span>${esc(t.name)}</span><small>${esc(t.next || '')}</small></button>`).join('');
    }).catch(() => { const c = $('#st-tasks span'); if (c) c.textContent = 'Aucune tâche'; });
    fabro.invoke('mem:list').then((M) => { const c = $('#st-mem span'); if (c) c.textContent = `${M.items.length} souvenirs`; }).catch(() => {});
    hookComposer(); ring();
    try {
      const ph = await fabro.invoke('home:phrase', S.account && S.account.name);
      const h = $('#phrase'); if (!h) return;
      h.innerHTML = esc(ph.text).replace(/\{([^}]+)\}/g, '<em>$1</em>'); h.classList.toggle('long', ph.text.length > 34);
      if (ph.sub) $('#phrase-sub').innerHTML = esc(ph.sub) + (ph.project ? ' <button class="lnk" data-go="projects">Ouvrir le projet</button>' : '');
    } catch { const h = $('#phrase'); if (h) h.textContent = `Bonjour ${S.account ? S.account.name : ''}.`; }
  }
  // Anneau de pixels autour du portrait : il « respire » au repos (désactivé si animations coupées).
  function ring() {
    const cv = $('.px-ring'); if (!cv) return; const x = cv.getContext('2d'), N = 28, R = 56, col = getComputedStyle($('.win')).getPropertyValue('--m').trim() || '#4a66a0';
    const still = document.documentElement.dataset.motion === 'off'; let t = 0;
    const draw = () => { if (!cv.isConnected) return; x.clearRect(0, 0, 128, 128);
      for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2 - Math.PI / 2, v = still ? .35 : .18 + .5 * Math.max(0, Math.sin(a * 2 - t)) ** 3;
        x.globalAlpha = v; x.fillStyle = col; x.fillRect(Math.round(64 + Math.cos(a) * R) - 3, Math.round(64 + Math.sin(a) * R) - 3, 6, 6); }
      t += .15; if (!still) setTimeout(() => requestAnimationFrame(draw), document.hidden || !document.hasFocus() ? 1500 : 80); }; // 12 pictures a second, almost none when nobody looks
    draw();
  }
  const ago = (t) => { const m = (Date.now() - t) / 6e4; if (m < 60) return `il y a ${Math.max(1, Math.round(m))} min`; if (m < 1440) return `il y a ${Math.round(m / 60)} h`; if (m < 2880) return 'hier'; return new Date(t).toLocaleDateString('fr-FR', { weekday: 'long' }); };

  function chat(el) {
    const c = S.conv;
    el.innerHTML = `<div class="content" id="scroll"><div class="col" id="msgs">${c.messages.map(msgHtml).join('')}</div></div>
      <div id="notice-slot"></div><button class="down-btn" data-act="down" title="Aller en bas">${icon('down')}</button><div class="dock">${composer(1, 'Réponds…')}</div>`;
    hookComposer(); scrollEnd(true);
    hookPulse(); hookDock();
  }
  // The conversation scrolls under the chat bar: its bottom margin follows the real height of the bar.
  let dockRo = null;
  function hookDock() {
    const s = $('#scroll'), d = $('.dock'), b = $('.down-btn'); if (!s || !d) return;
    if (dockRo) dockRo.disconnect();
    dockRo = new ResizeObserver(() => { const near = s.scrollHeight - s.scrollTop - s.clientHeight < 60; $('.win').style.setProperty('--dock-h', d.offsetHeight + 'px'); if (near) s.scrollTop = s.scrollHeight; }); dockRo.observe(d);
    s.addEventListener('scroll', () => b.classList.toggle('show', s.scrollHeight - s.scrollTop - s.clientHeight > 260), { passive: true });
  }
  // End of an answer: only the last message, the chat bar and the frame change (a long chat is not rebuilt).
  function finish(m) {
    const w = $('.win'), last = $$('#msgs .msg').pop(); if (S.view !== 'chat' || !last || last.classList.contains('user')) return render();
    w.toggleAttribute('data-gen', !!S.streaming); last.outerHTML = msgHtml(m, S.conv.messages.length - 1); $('.dock').innerHTML = composer(1, 'Réponds…'); hookComposer(); paintSide(); paintBar(); scrollEnd();
  }
  // Pixel indicator around the answering model's icon (ui/pulse.js): loading, thinking, writing + live tok/s.
  let pulseState = 'loading';
  function hookPulse() {
    if (!window.FabroPulse) return;
    if (!(S.streaming && S.conv && S.streaming === S.conv.id)) return window.FabroPulse.stop(true);
    const by = $$('#msgs .msg:not(.user) .by').pop(); if (!by) return;
    window.FabroPulse.attach(by.querySelector('.mico'), by.querySelector('small'));
    window.FabroPulse.set(pulseState);
  }
  const pulse = (st) => { pulseState = st; if (window.FabroPulse) window.FabroPulse.set(st); };
  function msgHtml(m, i) {
    if (m.role === 'user') return `<div class="msg user">${m.files && m.files.length ? `<div class="files">${m.files.map((f) => `<span class="fchip">${icon('file') || icon('doc')}<span>${esc(f.name)}</span></span>`).join('')}</div>` : ''}<div class="b">${esc(m.content).replace(/\n/g, '<br>')}</div>${m.content ? `<div class="meta"><button class="ib" data-act="copy" data-i="${i}" title="Copier">${icon('copy')}</button><button class="ib" data-act="edit" data-i="${i}" title="Modifier">${icon('edit') || icon('pencil')}</button></div>` : ''}</div>`;
    const p = preset(m.model || S.model);
    return `<div class="msg" data-i="${i}"><div class="by">${mico(p.key)}${esc(p.name)}<small>${m.tokS ? m.tokS + ' tok/s' : ''}</small></div>
      ${m.agent ? agentBlock(m) : ''}<div class="md">${mdMsg(m)}${m.error ? `<p class="err">${esc(errText(m.error))}</p>` : ''}${m.stopped ? '<p style="color:var(--faint);font-size:var(--fs-sm)">Arrêté.</p>' : ''}</div>
      ${!m.content ? '' : `<div class="meta"><button class="ib" data-act="copy" data-i="${i}" title="Copier">${icon('copy')}</button><button class="ib" data-act="regen" data-i="${i}" title="Régénérer">${icon('refresh') || icon('redo')}</button>
        <button class="ib rate ${m.rate === 1 ? 'on' : ''}" data-act="rate" data-v="1" data-i="${i}" title="Bonne réponse">+</button><button class="ib rate ${m.rate === -1 ? 'on' : ''}" data-act="rate" data-v="-1" data-i="${i}" title="Mauvaise réponse">−</button>
        ${S.settings.debug && m.debug ? `<button class="ib" data-act="debug" data-i="${i}" title="Debug">${icon('bug')}</button>` : ''}</div>`}${ruleHtml(m, i)}</div>`;
  }
  // Learned rule proposed after a correction: kept in Mon Fabro (Préférences) only on a click.
  function ruleHtml(m, i) {
    if (!m.rule || m.rule.answered) return '';
    return `<div class="rule-prop">${icon('sparkle')}<span>Retenir pour la suite : <b>${esc(m.rule.text)}</b></span><span class="sp"></span><button class="btn sm" data-act="rule" data-keep="1" data-i="${i}">Garder</button><button class="btn sm ghost" data-act="rule" data-keep="0" data-i="${i}">Non</button></div>`;
  }
  // Agent modes: the steps, then the work notebook (folded). Interrompre while it runs, Reprendre after a stop.
  const PHASE = { plan: 'Planification', exec: 'Recherche et lecture', critic: 'Relecture', write: 'Rédaction', done: 'Terminé' };
  function agentBlock(m) {
    const a = m.agent, c = S.conv, live = !!c && S.streaming === c.id && c.messages[c.messages.length - 1] === m;
    const stopped = !live && a.phase !== 'done';
    const steps = (a.plan || []).map((p) => `<li class="${p.status}">${esc(p.title)}</li>`).join('');
    const nb = (a.notebook || []).map((n) => `<li><b>${esc(n.kind)}</b> ${esc(n.text)}</li>`).join('');
    const reads = (a.sources || []).filter((x) => x.read).length;
    return `<div class="agent" data-agent>
      <div class="ah"><span class="dot ${live ? 'run' : ''}"></span><b>${a.mode === 'ultra' ? 'Agent Ultra' : 'Agent Basic'}</b><span class="ph">${esc(stopped ? 'Interrompu' : PHASE[a.phase] || '')}${live && a.detail ? ' — ' + esc(a.detail) : ''}</span><span class="sp"></span>
        <small>${reads} page${reads > 1 ? 's' : ''} lue${reads > 1 ? 's' : ''}</small>
        ${live ? '<button class="btn" data-act="stop">Interrompre</button>' : stopped ? '<button class="btn pri" data-act="resume">Reprendre</button>' : ''}</div>
      ${steps ? `<ol class="steps">${steps}</ol>` : ''}
      ${a.critique && !a.critique.ok && a.critique.missing.length ? `<p class="crit">Critique : ${esc(a.critique.missing.join(' · '))}</p>` : ''}
      <details><summary>Carnet de travail (${(a.notebook || []).length})</summary><ul class="nb">${nb || '<li>Vide pour l\'instant.</li>'}</ul></details></div>`;
  }
  function paintAgent(m) {
    const last = $$('#msgs .msg').pop(); if (!last) return;
    const old = $('[data-agent]', last); const open = old && $('details', old).open;
    const tmp = document.createElement('div'); tmp.innerHTML = agentBlock(m); const nu = tmp.firstElementChild;
    if (open) $('details', nu).open = true;
    if (old) old.replaceWith(nu); else $('.md', last).before(nu);
    scrollEnd();
  }
  function dialog(html, cls = '') {
    const sc = document.createElement('div'); sc.className = 'scrim';
    sc.innerHTML = `<div class="dialog ${cls}">${html}${/class="row-b end"/.test(html) ? '' : '<div class="actions"><button class="btn" data-r="0">Fermer</button></div>'}</div>`;
    sc.onclick = (e) => { if (e.target === sc || e.target.closest('[data-r]')) sc.remove(); };
    $('.win').appendChild(sc); return sc;
  }
  function debugDialog(m) {
    const d = m.debug || {};
    const calls = (d.calls || []).map((c) => `<tr><td>${esc(c.role)}</td><td>${c.promptTokens || '–'}</td><td>${c.tokens}</td><td>${c.secs} s</td></tr><tr><td colspan="4"><pre>${esc(c.out)}</pre></td></tr>`).join('');
    dialog(`<div class="hd"><h3>Debug</h3></div><dl class="facts"><dt>Modèle</dt><dd>${esc(d.model || '')}</dd><dt>Mode</dt><dd>${esc(d.mode || '')}</dd><dt>Contexte</dt><dd>${d.ctx || ''} tokens</dd><dt>Vitesse</dt><dd>${d.tokS || '–'} tok/s</dd><dt>Durée</dt><dd>${d.secs || 0} s</dd>${d.promptTokens ? `<dt>Prompt</dt><dd>${d.promptTokens} tokens</dd>` : ''}${d.search ? `<dt>Recherche</dt><dd>${esc(JSON.stringify(d.search))}</dd>` : ''}</dl>
      ${d.prompt ? `<h5>Prompt système</h5><pre class="dbg">${esc(d.prompt)}</pre>` : ''}${calls ? `<h5>Appels de la boucle Écho</h5><table class="dbgt"><tr><th>Rôle</th><th>Prompt</th><th>Sortie</th><th>Temps</th></tr>${calls}</table>` : ''}`, 'wide');
  }
  const errText = (e) => /OUT_OF_MEMORY|NO_ROOM/.test(e) ? 'Pas assez de mémoire pour ce modèle. Essaie un modèle plus petit ou un contexte plus court.' : e;
  const md = (t) => DOMPurify.sanitize(marked.parse(String(t || ''), { breaks: false, gfm: true }));
  // MyCahier artifacts in a reply: [[artefact:id]] → a card; a block still being written → « en cours ».
  const ART_KIND = { cahierdoc: ['Document', 'doc'], cahierslide: ['Présentation', 'layers'], cahiertab: ['Tableau', 'grid'], html: ['Page', 'code'] };
  function mdMsg(m) {
    let t = String(m.content || '');
    t = t.replace(/<artefact\b[^>]*>[\s\S]*?(<\/artefact>|$)/gi, '\n\n@@ARTW@@\n\n').replace(/\[\[artefact:([\w-]+)\]\]/g, '\n\n@@ART:$1@@\n\n');
    const meta = (id) => (m.artifacts || []).find((a) => a.id === id) || { title: 'Artefact', kind: 'html' };
    return md(t).replace(/<p>@@ARTW@@<\/p>|@@ARTW@@/g, `<div class="art-chip busy">${icon('layers')}<span><b>Création de l'artefact…</b><small>MyCahier</small></span></div>`)
      .replace(/<p>@@ART:([\w-]+)@@<\/p>|@@ART:([\w-]+)@@/g, (x, a, b) => { const id = a || b; const r = meta(id); const k = ART_KIND[r.kind] || ART_KIND.html;
        return `<button class="art-chip" data-art-open="${esc(id)}">${icon(k[1]) || icon('layers')}<span><b>${esc(r.title)}</b><small>${k[0]} · MyCahier</small></span><span class="sp"></span><span class="go">Ouvrir</span></button>`; });
  }
  function scrollEnd(force) { const s = $('#scroll'); if (!s) return; if (force || s.scrollHeight - s.scrollTop - s.clientHeight < 120) s.scrollTop = s.scrollHeight; }

  function hookComposer() {
    const ta = $('#input'); if (!ta) return;
    const dk = S.view === 'chat' && S.conv ? S.conv.id : 'home'; // what is being typed is kept per conversation
    let early = false; // first letters typed: the model loads and reads the conversation while the user writes
    const grow = () => { S.drafts[dk] = ta.value; if (!early && ta.value.trim().length > 2 && S.mode === 'chat' && !S.streaming) { early = true; const c = (S.view === 'chat' && S.conv) || {}; fabro.invoke('chat:ready', { convId: c.ephemeral ? null : c.id || null, model: S.model, project: S.view === 'chat' ? c.project || null : S.ephemeral ? null : S.project || null }).catch(() => {}); } ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, cbs().maxRows * 22) + 'px'; const b = $('#send'); if (b && b.dataset.act === 'send') b.classList.toggle('off', !ta.value.trim() && !S.files.some((f) => !f.busy)); };
    ta.addEventListener('input', grow);
    // Drag and drop files anywhere on the chat bar, or paste them.
    const box = ta.closest('.composer');
    if (box && !box.dataset.dnd) {
      box.dataset.dnd = '1';
      box.addEventListener('dragover', (e) => { if ([...(e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); box.classList.add('drop'); } });
      box.addEventListener('dragleave', () => box.classList.remove('drop'));
      box.addEventListener('drop', (e) => { box.classList.remove('drop'); if (e.dataTransfer.files.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); } });
      ta.addEventListener('paste', (e) => { const fl = [...(e.clipboardData.files || [])]; if (fl.length) { e.preventDefault(); addFiles(fl); } });
    }
    ta.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.isComposing) return; const nl = cbs().enter === 'newline'; if (nl ? (e.ctrlKey || e.metaKey) : !e.shiftKey) { e.preventDefault(); sendMsg(); } });
    if (S.drafts[dk] && !ta.value) { ta.value = S.drafts[dk]; grow(); }
    setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) ta.focus(); }, 0);
    if (G) G.scan();
  }

  // ── Sending ───────────────────────────────────────────────────────────────
  async function sendMsg(textIn) {
    const ta = $('#input');
    let text = (textIn || (ta && ta.value) || '').trim();
    if (window.FabroModAPI && !textIn && text.startsWith('/') && window.FabroModAPI.commands().some((c) => text.slice(1).toLowerCase().split(/\s/)[0] === c.name)) {
      if (ta) { ta.value = ''; ta.dispatchEvent(new Event('input')); }
      await window.FabroModAPI.tryCommand(text, { send: (t) => sendMsg(String(t)), insert: (t) => { const i = $('#input'); if (i) { i.value = String(t); i.dispatchEvent(new Event('input')); i.focus(); } } });
      return;
    }
    if (window.FabroModAPI && text) text = window.FabroModAPI.emit('send', text);
    if (S.files.some((f) => f.busy)) { notice('Patiente, je lis encore le fichier.'); return; }
    const files = textIn ? [] : S.files.map(({ name, kind, text: t }) => ({ name, kind, text: t }));
    if ((!text && !files.length) || (S.streaming && S.conv && S.streaming === S.conv.id)) return;
    const isNew = S.view !== 'chat' || !S.conv;
    if (isNew) S.conv = { id: null, title: text.slice(0, 48), messages: [], ephemeral: S.ephemeral, model: S.model, project: S.ephemeral ? null : S.project || null };
    S.conv.messages.push({ role: 'user', content: text, files: files.map((f) => ({ name: f.name, kind: f.kind })) });
    const from = isNew && ta ? ta.closest('.composer').getBoundingClientRect() : null;
    if (ta) ta.value = ''; S.drafts.home = ''; if (S.conv.id) S.drafts[S.conv.id] = '';
    const held = S.files; S.files = [];
    const r = await fabro.invoke('chat:send', { convId: S.conv.id, text, model: S.model, mode: S.mode, ephemeral: S.conv.ephemeral, files, project: S.conv.project || null });
    S.conv.id = r.convId; if (r.title) S.conv.title = r.title;
    S.view = 'chat';
    if (r.kept === false) {
      S.conv.messages.pop();
      if (!S.conv.messages.length) { S.view = 'home'; S.conv = null; }
      S.files = held; render(); const t2 = $('#input'); if (t2) { t2.value = text; t2.dispatchEvent(new Event('input')); }
      if (r.refusal) notice(r.refusal.message, r.refusal.suggest ? { label: `Passer à ${preset(r.refusal.suggest).name}`, run: () => { S.model = r.refusal.suggest; save(); renderView(); sendMsg(text); } } : null);
      else installCard(r.needsInstall);
      return;
    }
    S.conv.messages.push({ role: 'assistant', content: '', model: S.model });
    S.streaming = S.conv.id;
    render(); refreshConvs();
    if (G && !G.calm()) { G.flip($('.dock .composer'), from); const u = $$('#msgs .msg.user').pop(); if (u) u.classList.add('enter-msg'); }
  }

  let pend = '';
  fabro.on('chat', (d) => {
    const c = S.conv; if (!c || c.id !== d.convId) { if (d.status === 'done' || d.status === 'error') { S.streaming = null; const w = $('.win'); if (w) w.removeAttribute('data-gen'); refreshConvs(); } return; }
    const m = c.messages[c.messages.length - 1];
    if (d.debug) { m.debug = d.debug; if (S.settings.debug && !S.streaming) render(); return; }
    if (d.agent) { m.agent = d.agent; paintAgent(m); return; }
    if (d.tool) return;
    if (d.thinking) { pulse('thinking'); return; }
    if (d.tok) { if (window.FabroPulse) { pulseState = 'writing'; window.FabroPulse.tok(); } m.content += d.tok; pend = m.content; window.FabroStream.plan(paint); return; }
    if (d.rule) { m.rule = d.rule; render(); return; }
    if (d.artifacts) { m.content = d.content; m.artifacts = d.artifacts; if (!S.streaming) render(); return; }
    if (d.learned) { notice(`Fabro a retenu ${d.learned} chose${d.learned > 1 ? 's' : ''} sur toi. Tu peux le voir dans Mon Fabro.`); return; }
    if (d.status === 'summarizing' || d.status === 'searching') pulse('thinking');
    if (d.status === 'summarizing') { const by = $$('.msg .by small').pop(); if (by) by.textContent = 'résumé de la conversation…'; return; }
    if (d.status === 'searching') { const by = $$('.msg .by small').pop(); if (by) by.textContent = 'recherche sur le web…'; return; }
    if (d.status === 'loading' || d.status === 'thinking') { pulse(d.status); const by = $$('.msg .by small').pop(); if (by) by.textContent = d.status === 'loading' ? 'chargement du modèle…' : ''; return; }
    if (d.status === 'done' || d.status === 'error') {
      if (d.tokS) m.tokS = d.tokS; if (d.stopped) m.stopped = true; if (d.error) m.error = d.error; if (d.final) m.content = d.final;
      window.FabroStream.stop();
      if (window.FabroPulse) window.FabroPulse.stop(); pulseState = 'loading';
      S.streaming = null; finish(m); refreshConvs();
      if (d.status === 'done' && window.FabroModAPI) window.FabroModAPI.emit('reply', m.content);
      if (d.status === 'done' && c.messages.length === 2 && !c.ephemeral) maybeFeedback();
      if (d.learned) notice(`Fabro a retenu ${d.learned} chose${d.learned > 1 ? 's' : ''} sur toi (Mon Fabro).`);
    }
  });
  // Feedback banner: after a thumbs down, or about every 20 conversations. Nothing leaves without a click.
  function feedbackBanner(rate) {
    if (S.settings.feedback === false || $('.fb')) return;
    const c = S.conv; const n = document.createElement('div'); n.className = 'note fb';
    n.innerHTML = `<div style="flex:1"><b>${rate === -1 ? 'Qu\'est-ce qui n\'allait pas ?' : 'Un avis sur Fabro ?'}</b><p class="meta" style="margin:2px 0 6px">Quand une IA rate, ça nous montre où nos méthodes d'apprentissage doivent progresser.</p>
      <textarea id="fb-text" rows="2" placeholder="Ton avis (facultatif)"></textarea>
      <div class="row-b"><button class="btn pri" data-fb="1">Envoyer mon avis</button>${c ? '<button class="btn" data-fb="2">Avis + conversation</button>' : ''}<button class="btn" data-fb="0">Non merci</button></div></div>`;
    n.onclick = async (e) => {
      const b = e.target.closest('[data-fb]'); if (!b) return;
      const k = b.dataset.fb; n.remove(); if (k === '0') return;
      const r = await fabro.invoke('feedback:send', { rating: rate, comment: $('#fb-text', n).value, convId: c && c.id, withConv: k === '2', model: c && c.messages.length ? c.messages[c.messages.length - 1].model : '' }).catch((err) => ({ sent: false, error: err.message }));
      notice(r.sent ? 'Merci, c\'est envoyé.' : 'Pas pu envoyer pour l\'instant. Ton avis est gardé sur ton ordinateur.');
    };
    const host = $('.dock .composer') || $('.start .composer'); if (host) host.parentNode.insertBefore(n, host);
  }
  function maybeFeedback() {
    const k = +(localStorage.getItem('fabro.convCount') || 0) + 1; localStorage.setItem('fabro.convCount', k);
    if (k % 20 === 0) setTimeout(() => feedbackBanner(0), 800);
  }
  fabro.on('notify', (d) => {
    if (!document.hidden && document.hasFocus()) return;
    try { if (Notification.permission === 'granted') new Notification(d.title, { body: d.body }); else if (Notification.permission !== 'denied') Notification.requestPermission(); } catch {}
  });
  function paint() {
    const last = $$('#msgs .msg').pop(); if (!last) return;
    const box = $('.md', last); if (box && S.streaming) window.FabroStream.draw(box, pend, (t) => mdMsg({ content: t }));
    scrollEnd();
  }

  function notice(text, btn) {
    const slot = $('#notice-slot') || $('.start');
    const n = document.createElement('div'); n.className = 'refuse';
    n.innerHTML = `${icon('info')}<span>${esc(text)}</span>${btn ? `<button class="btn">${esc(btn.label)}</button>` : ''}`;
    if (btn) $('.btn', n).onclick = () => { n.remove(); btn.run(); };
    $$('.refuse').forEach((x) => x.remove());
    ($('#sheet')).appendChild(n);
    setTimeout(() => n.classList.add('out'), 6000); setTimeout(() => n.remove(), 6400);
  }
  function installCard(key) {
    const p = S.models.find((m) => m.key === key) || preset(key);
    $$('.install-card').forEach((x) => x.remove());
    const d = document.createElement('div'); d.className = 'note install-card'; d.id = 'install-' + key;
    d.innerHTML = `${mico(key)}<span class="txt" style="flex:1">${esc(p.name)} n'est pas encore installé (${String(p.sizeGB).replace('.', ',')} Go). Installe-le pour lui parler.</span><button class="btn pri">Installer</button>`;
    $('.btn', d).onclick = () => { $('.btn', d).remove(); startInstall(key); };
    const host = $('.dock .composer') || $('.start .composer');
    host.parentNode.insertBefore(d, host);
  }

  // ── Models ────────────────────────────────────────────────────────────────
  async function startInstall(key) {
    const p = S.models.find((m) => m.key === key);
    if (p && p.heavy) { const ok = await heavyDialog(p); if (!ok) return; }
    const lib = window.FabroWhere ? await window.FabroWhere.library(p && p.sizeGB) : undefined; if (lib === null) return;
    try { const id = await fabro.invoke('models:install', key, lib); S.dl[id] = { key }; }
    catch (e) { notice('Téléchargement impossible : ' + e.message); }
  }
  fabro.on('dl', (d) => {
    const st = S.dl[d.id]; if (!st && !(d.model)) return;
    const key = st ? st.key : null;
    if (d.status === 'done' || d.status === 'verified') { $$('.install-card').forEach((x) => x.remove()); notice(`${st && st.name ? st.name : key ? preset(key).name : 'Modèle'} est installé.`); loadModels().then(() => { if (S.view === 'settings') renderView(); }); return; }
    if (d.status === 'error') { notice('Téléchargement interrompu : ' + (d.error || '')); return; }
    const pct = d.total ? Math.round(d.received / d.total * 100) : 0;
    $$(`[data-prog="${key}"]`).forEach((e) => { e.textContent = `${pct} %`; });
    const card = $('#install-' + key); if (card) $('.txt', card).textContent = `Téléchargement de ${preset(key).name}… ${pct} %`;
  });
  async function loadModels() {
    S.models = await fabro.invoke('models:fabro');
    S.others = await fabro.invoke('models:others').catch(() => []);
    if (/^[xos]:/.test(String(S.model)) && !S.others.find((m) => m.key === S.model)) { S.model = S.presets.default; save(); }
  }
  function heavyDialog(p) {
    return new Promise(async (resolve) => {
      const disk = await fabro.invoke('models:disk').catch(() => null);
      const chat = S.models.find((m) => m.key === 'chat');
      const sc = document.createElement('div'); sc.className = 'scrim';
      sc.innerHTML = `<div class="dialog"><div class="hd">${mico(p.key)}<h3>Installer ${esc(p.name)} ?</h3></div>
        <p>${p.fits ? 'C\'est un gros modèle. Sur ton ordinateur, il marchera, mais lentement.' : 'Ce modèle est trop gros pour la mémoire de ton ordinateur. Il risque de ne pas démarrer.'}</p>
        <dl class="facts"><dt>Taille</dt><dd>${p.sizeGB} Go à télécharger</dd><dt>Mémoire</dt><dd>${p.gpuGB} Go de carte graphique + ${p.ramGB} Go de RAM</dd>
        <dt>Vitesse estimée</dt><dd>~${p.tokS} mots par seconde${chat ? ` (Fabro Chat : ~${chat.tokS})` : ''}</dd>${disk != null ? `<dt>Disque libre</dt><dd>${disk} Go</dd>` : ''}</dl>
        <div class="actions"><button class="btn" data-r="0">Annuler</button><button class="btn pri" data-r="1">Installer quand même</button></div></div>`;
      sc.onclick = (e) => { const b = e.target.closest('[data-r]'); if (b || e.target === sc) { sc.remove(); resolve(b && b.dataset.r === '1'); } };
      $('.win').appendChild(sc);
    });
  }

  // ── Settings ──────────────────────────────────────────────────────────────
  let setTab = 'models';
  async function legacySet(tab, b) {
    const setTab = tab;
    if (setTab === 'fabro') {
      const M = await fabro.invoke('mem:list').catch(() => ({ cats: {}, items: [] }));
      const groups = Object.entries(M.cats).map(([k, label]) => { const l = M.items.filter((m) => m.cat === k); return `<div class="group"><h5>${esc(label)} <span class="meta">${l.length}</span></h5><div class="list">${l.map((m) => `<div class="li"><span>${esc(m.text)}</span><span class="sp"></span><span class="meta">${m.origin === 'deduit' ? 'déduit' : 'dit par toi'} · ${new Date(m.date).toLocaleDateString('fr-FR')}</span><button class="ib" data-act="mem-edit" data-id="${m.id}" data-text="${esc(m.text)}" title="Modifier">${icon('edit')}</button><button class="ib" data-act="mem-del" data-id="${m.id}" title="Oublier">${icon('trash')}</button></div>`).join('') || '<div class="li"><span class="meta">Rien pour l\'instant.</span></div>'}</div></div>`; }).join('');
      b.innerHTML = `<h3>Mon Fabro</h3><p class="lead">Ce que Fabro retient de toi. Les modes Agent l'enrichissent, le mode Chat le lit. Tout est modifiable.</p>
      <div class="list"><div class="li"><input class="hfq" id="mem-text" placeholder="Ajouter un souvenir… (ex. je travaille dans l'audiovisuel)"><select id="mem-cat">${Object.entries(M.cats).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select><button class="btn" data-act="mem-add">Ajouter</button></div></div>
      ${groups}
      <div class="group"><h5>Réglages</h5><div class="list"><label class="li"><span>Mémoire</span><span class="sp"></span><input type="checkbox" data-set="memory" ${S.settings.memory !== false ? 'checked' : ''}></label><label class="li"><span>Proposer des règles apprises<small class="meta" style="display:block">Après une correction (« plus court »…), Fabro propose de la retenir. Rien sans ton clic.</small></span><span class="sp"></span><input type="checkbox" data-set="learnRules" ${S.settings.learnRules !== false ? 'checked' : ''}></label>
      <label class="li"><span>Bandeau d'avis</span><span class="sp"></span><input type="checkbox" data-set="feedback" ${S.settings.feedback !== false ? 'checked' : ''}></label><label class="li"><span>Phrase d'accueil personnalisée</span><span class="sp"></span><input type="checkbox" data-set="homePhrase" ${S.settings.homePhrase !== false ? 'checked' : ''}></label>
      <label class="li"><span>Animations</span><span class="sp"></span><input type="checkbox" data-set="motion" ${S.settings.motion !== false ? 'checked' : ''}></label></div></div>`; return; }
    if (setTab === 'res') { const sp = await fabro.invoke('specs'); b.innerHTML = `<h3>Ressources</h3><p class="lead">Ce que Fabro a détecté sur ton ordinateur.</p><dl class="facts">
      <dt>Carte graphique</dt><dd>${esc((sp.gpus && sp.gpus[0] && sp.gpus[0].name) || 'aucune')} ${sp.gpuBudgetGB ? `· ${sp.gpuBudgetGB} Go utilisables` : ''}</dd><dt>RAM</dt><dd>${sp.ramBudgetGB} Go utilisables</dd><dt>Accélération</dt><dd>${esc(sp.accel)}</dd><dt>Processeur</dt><dd>${sp.cores || ''} cœurs</dd></dl>`; return; }
    b.innerHTML = `<h3>Avancé</h3><p class="lead">Pour comprendre ce que fait Fabro, ou joindre une conversation à un bug.</p>
      <div class="list"><label class="li"><span>Mode Debug<small class="meta" style="display:block">Sous chaque réponse : prompt assemblé, appels de la boucle Écho, tokens/s, contexte.</small></span><span class="sp"></span><input type="checkbox" data-set="debug" ${S.settings.debug ? 'checked' : ''}></label>
      <div class="li"><span>Exporter une conversation<small class="meta" style="display:block">Menu « … » d'un chat › Exporter. Rapport HTML + JSON technique, chemins et dossier perso masqués.</small></span></div></div>`;
  }
  const settingsCtx = () => ({ S, $, $$, esc, icon, mico, preset, notice, renderView, loadModels, modelsPane, hookSlider, applyTheme, dialog, legacy: legacySet, go });
  function settings(el) {
    return window.FabroSettings.render(el, settingsCtx(), setTab);
  }
  function modelsPane() {
    const cur = S.model;
    const cards = S.models.map((m) => `<div class="card ${m.key === cur ? 'cur' : ''}" data-mkey="${m.key}">${mico(m.key)}<div><h4>${esc(m.name)}${m.key === S.presets.default ? ' <span class="tag">par défaut</span>' : ''}</h4>
      <div class="base">Basé sur ${esc(m.base)} · ${esc(m.license)}</div><p>${esc(m.blurb)}</p>
      <div class="speed" style="${mcolor(m.key)}" title="Vitesse ${m.installed ? 'mesurée' : 'estimée'} sur ton ordinateur"><i style="width:${Math.min(100, Math.round((m.tokS || 0) / 80 * 100))}%"></i></div>
      <div class="f">${m.installed ? '<span class="ok">Installé</span>· ' : ''}${String(m.sizeGB).replace('.', ',')} Go · ~${m.tokS} tok/s${m.installed ? '' : ' estimés'}<span style="flex:1"></span><button class="btn cfg" title="Réglages du modèle">${icon('wrench')}Régler</button>
      ${m.installed ? (m.key === cur ? '' : `<button class="btn" data-use="${m.key}">Utiliser</button>`) : `<span data-prog="${m.key}" style="margin-right:6px"></span><button class="btn" data-install="${m.key}">Installer</button>`}</div></div></div>`).join('');
    const p = S.models.find((m) => m.key === cur) || S.models[1];
    return `<h3>Mes modèles</h3><p class="lead">Testés avec Fabro et réglés pour ton ordinateur.</p><div class="cards">${cards}</div>
      <div class="group"><h5>Fenêtre de contexte — ${esc(p.name)}</h5><div class="slider" id="ctx" data-key="${p.key}" data-native="${p.nativeCtx}" data-reco="${p.ctx}"></div></div>
      <div class="group"><h5>Non testés</h5><div class="banner warn">${icon('warning')}<span>Pas testés avec Fabro. On ne garantit pas leur comportement (outils, langue, longueur).</span></div>
      <div class="list">${(S.others || []).map((m) => `<div class="li" data-mkey="${esc(m.key)}">${mico(m.key, 'sm')}<span>${esc(m.name)}</span><span class="sp"></span><button class="ib cfg" title="Réglages">${icon('wrench')}</button><span class="meta">${esc(m.source)} · ${String(m.sizeGB).replace('.', ',')} Go</span>${m.key === S.model ? '<span class="tag">utilisé</span>' : `<button class="btn" data-use="${esc(m.key)}">Utiliser</button>`}</div>`).join('')
        || '<div class="li"><span class="meta">Aucun modèle Ollama ou LM Studio trouvé sur cet ordinateur.</span></div>'}
        <div class="li"><span>Chercher à nouveau dans Ollama et LM Studio</span><span class="sp"></span><button class="btn" data-act="rescan">${icon('refresh')}Chercher</button></div>
        <div class="li"><input class="hfq" id="hfq" placeholder="Chercher un modèle GGUF sur Hugging Face…"><button class="btn" data-act="hf">${icon('search')}Chercher</button></div></div>
      <div class="list" id="hfres"></div></div>`;
  }
  // Context slider: log scale 4k → 1M. Beyond native: greyed. Beyond VRAM: hatched + warning.
  function hookSlider() {
    const el = $('#ctx'); if (!el) return;
    const key = el.dataset.key, native = +el.dataset.native, reco = +el.dataset.reco;
    const m = S.models.find((x) => x.key === key);
    const lo = Math.log2(4096), hi = Math.log2(1048576), pos = (v) => (Math.log2(v) - lo) / (hi - lo) * 100;
    // KV cache ~ 0.11 MB/token for these sizes (q8 halves it); what fits next to the weights on the GPU.
    const kvMB = { tiny: 0.03, small: 0.06, medium: 0.05, large: 0.04 }[m.size] || 0.08;
    const sp = S.specs || {}, gpu = sp.accel !== 'cpu' && sp.gpuBudgetGB > 0;
    const left = gpu ? Math.max(0, sp.gpuBudgetGB - m.sizeGB) : Math.max(0, (sp.ramBudgetGB || 8) - m.sizeGB);
    const vramMax = Math.max(4096, Math.floor(left * 1024 / kvMB));
    let v = (S.settings.ctxByModel || {})[key] || reco;
    const draw = () => {
      const over = v > vramMax, extraGB = over ? ((v - vramMax) * kvMB / 1024).toFixed(1).replace('.', ',') : 0;
      el.innerHTML = `<div class="top"><span class="val">${v >= 1048576 ? '1 M' : Math.round(v / 1024) + ' k'} tokens</span><span style="color:var(--muted);font-size:var(--fs-xs)">≈ ${Math.round(v / 450)} pages</span></div>
        <div class="track" id="trk"><span class="reco" style="left:${pos(reco)}%">recommandé</span><div class="seg fast" style="width:${Math.min(pos(vramMax), pos(native))}%"></div><div class="seg ram" style="width:${Math.max(0, pos(native) - pos(vramMax))}%"></div><div class="seg off" style="flex:1"></div><div class="knob" style="left:${pos(v)}%"></div></div>
        <div class="ticks"><span>4 k</span><span>32 k</span><span>128 k</span><span class="${native < 262144 ? 'dim' : ''}">256 k</span><span class="${native < 1048576 ? 'dim' : ''}">1 M</span></div>
        ${over ? `<div class="banner warn">${icon('warning')}<span>${gpu ? `Ça déborde de la carte graphique : ~${extraGB} Go de RAM en plus, réponses plus lentes.` : `Ça dépasse la mémoire libre : ~${extraGB} Go de plus, l'ordinateur risque de ramer.`}</span></div>` : ''}
        ${native < 1048576 ? `<p style="color:var(--faint);font-size:var(--fs-2xs);margin:8px 0 0">Au-delà de ${Math.round(native / 1024)} k, ce modèle ne sait pas faire (grisé).</p>` : ''}`;
    };
    draw();
    const set = (x) => { const t = $('#trk').getBoundingClientRect(); const f = Math.min(1, Math.max(0, (x - t.left) / t.width)); v = Math.min(native, Math.round(2 ** (lo + f * (hi - lo)) / 1024) * 1024); draw(); };
    el.addEventListener('pointerdown', (e) => { if (!e.target.closest('.track')) return; set(e.clientX); const mv = (ev) => set(ev.clientX); const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); const c = { ...(S.settings.ctxByModel || {}), [key]: v }; S.settings.ctxByModel = c; fabro.invoke('settings:set', { ctxByModel: c }); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); });
  }

  function chatsView(el) {
    el.innerHTML = `<div class="content"><div class="col" style="padding-top:28px"><h3 style="margin:0 0 12px;font-size:20px">${S.view === 'search' ? 'Rechercher' : 'Chats'}</h3>
      <input id="q" class="search-in" placeholder="Chercher dans tes chats…" autocomplete="off"><div class="list" id="res"></div></div></div>`;
    const res = $('#res');
    const show = (list) => { res.innerHTML = list.map((c) => `<button class="li conv-li" data-conv="${c.id}"><span>${c.snippet ? c.snippet : esc(c.title)}</span><span class="sp"></span><span style="color:var(--faint);font-size:var(--fs-xs)">${c.updatedAt ? ago(c.updatedAt) : ''}</span></button>`).join('') || '<p class="lead">Rien trouvé.</p>'; };
    show(S.convs);
    const q = $('#q'); q.focus();
    q.oninput = async () => { const t = q.value.trim(); if (!t) return show(S.convs); const r = await fabro.invoke('conv:search', t); show(r.map((x) => ({ id: x.id || x.convId, title: x.title, snippet: DOMPurify.sanitize(x.snippet || esc(x.title)) }))); };
  }

  function modsView(el) { setTab = 'mods'; return settings(el); }
  function applyTheme() {
    const t = localStorage.getItem('fabro.theme') || 'auto';
    document.documentElement.dataset.theme = t === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t;
    const s = localStorage.getItem('fabro.skin') || ''; if (s) document.documentElement.dataset.skin = s; else delete document.documentElement.dataset.skin;
    const st = S.settings || {}, de = document.documentElement;
    de.dataset.motion = st.motion === false ? 'off' : (st.motionLevel || 'normal');
    de.dataset.density = st.density || 'normal';
    de.style.zoom = st.uiScale && st.uiScale !== 100 ? st.uiScale / 100 : '';
    if (st.fontUi) de.style.setProperty('--font-ui', `"${st.fontUi}", -apple-system, "Segoe UI", sans-serif`); else de.style.removeProperty('--font-ui');
    if (G) { G.apply(st, S.specs); G.pill(); }
    if (window.FabroMods) window.FabroMods.apply();
  }

  // ── Menus ─────────────────────────────────────────────────────────────────
  // anchor: an element, or a point { x, y } for a right-click menu. Arrows move, Enter picks, Escape closes.
  let shut = { a: null, t: 0 };
  function pop(anchor, html, where = 'up') {
    $$('.pop').forEach((p) => p.remove());
    const p = document.createElement('div'); p.className = 'pop'; p.innerHTML = html; p.setAttribute('role', 'menu');
    if (shut.a === anchor && Date.now() - shut.t < 300) { shut.a = null; return p; } // a click on the open menu's button closes it
    $('.win').appendChild(p);
    const el = anchor instanceof Element, r = el ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y - 6 }, w = p.offsetWidth, h = p.offsetHeight;
    if (!el) where = anchor.y + h > innerHeight - 8 ? 'up' : 'down';
    const x = Math.max(8, Math.min(innerWidth - w - 8, r.left)); p.style.left = x + 'px';
    p.style.setProperty('--ox', Math.round(Math.min(w, Math.max(0, (el ? (r.left + r.right) / 2 : r.left) - x))) + 'px'); p.style.setProperty('--oy', where === 'up' ? '100%' : '0');
    if (where === 'up') { p.style.bottom = (innerHeight - r.top + 6) + 'px'; p.style.maxHeight = (r.top - 14) + 'px'; }
    else { p.style.top = (r.bottom + 6) + 'px'; p.style.maxHeight = (innerHeight - r.bottom - 14) + 'px'; }
    p.style.overflowY = 'auto';
    const off = (e) => { if (!p.contains(e.target)) { shut = { a: el && anchor.contains(e.target) ? anchor : null, t: Date.now() }; p.remove(); } };
    const keys = (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const l = $$('.mi:not(:disabled)', p); if (!l.length || /^(INPUT|TEXTAREA)$/.test((p.contains(document.activeElement) && document.activeElement.tagName) || '')) return;
      e.preventDefault(); const i = l.indexOf(document.activeElement); l[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + l.length) % l.length].focus();
    };
    p.remove = () => { removeEventListener('pointerdown', off); removeEventListener('keydown', keys, true); if (!p.isConnected) return; if (!G || G.calm()) return Element.prototype.remove.call(p); p.classList.add('bye'); setTimeout(() => Element.prototype.remove.call(p), 140); };
    addEventListener('keydown', keys, true); setTimeout(() => { if (p.isConnected) addEventListener('pointerdown', off); }, 0);
    if (G) G.scan();
    return p;
  }
  function modelMenu(btn) {
    const ord = (S.settings.chatbar && S.settings.chatbar.models) || null;
    const all = [...S.presets.models, ...(S.others || [])];
    const shown = ord ? ord.filter((x) => x.on).map((x) => all.find((m) => m.key === x.key)).filter(Boolean) : S.presets.models;
    const fab = shown.filter((m) => !/^[xos]:/.test(String(m.key))), oth = ord ? shown.filter((m) => /^[xos]:/.test(String(m.key))) : (S.others || []).slice(0, 6);
    const p = pop(btn, fab.map((m) => { const st = S.models.find((x) => x.key === m.key); return `<button class="mi ${m.key === S.model ? 'on' : ''}" data-pick="${m.key}">${mico(m.key)}<span><b>${esc(m.name)}</b><small>${esc(m.short || '')}${st && !st.installed ? ' · à installer' : ''}</small></span>${m.key === S.model ? `<span class="ck">${icon('check')}</span>` : ''}</button>`; }).join('') +
      (oth.length ? `<hr><div class="mlbl">Sur ton ordinateur · non testés</div>` + oth.map((m) => `<button class="mi ${m.key === S.model ? 'on' : ''}" data-pick="${esc(m.key)}">${mico(m.key)}<span><b>${esc(m.name)}</b><small>${esc(m.source)} · ${String(m.sizeGB).replace('.', ',')} Go</small></span>${m.key === S.model ? `<span class="ck">${icon('check')}</span>` : ''}</button>`).join('') : '') +
      `<hr><button class="mi" data-pick="untested"><span style="width:28px"></span><span><b>Non testés…</b><small>Autres modèles, sans garantie</small></span></button>`);
    p.onclick = (e) => { const b = e.target.closest('[data-pick]'); if (!b) return; p.remove(); if (b.dataset.pick === 'untested') { setTab = 'models'; go('settings'); return; } S.model = b.dataset.pick; save(); renderView(); };
  }
  function modeMenu(btn) {
    const p = pop(btn, `<button class="mi ${S.mode === 'chat' ? 'on' : ''}" data-mode="chat"><span><b>Chat</b><small>Réponses rapides, une recherche si utile</small></span>${S.mode === 'chat' ? `<span class="ck">${icon('check')}</span>` : ''}</button>
      <button class="mi ${S.mode === 'basic' ? 'on' : ''}" data-mode="basic"><span><b>Agent Basic</b><small>Un plan court, recherche et lecture, une relecture · 1 à 3 min</small></span>${S.mode === 'basic' ? `<span class="ck">${icon('check')}</span>` : ''}</button>
      <button class="mi ${S.mode === 'ultra' ? 'on' : ''}" data-mode="ultra"><span><b>Agent Ultra</b><small>Long travail sourcé, 2 sources par fait important · jusqu'à 30 min</small></span>${S.mode === 'ultra' ? `<span class="ck">${icon('check')}</span>` : ''}</button>`);
    p.onclick = (e) => { const b = e.target.closest('[data-mode]'); if (!b) return; S.mode = b.dataset.mode; p.remove(); renderView(); };
  }
  async function acctMenu(btn) {
    const st = await fabro.host('acct.status');
    if (window.FabroCloud) await window.FabroCloud.refresh();
    const p = pop(btn, `${window.FabroCloud ? window.FabroCloud.box(false) : ''}
      <div class="lbl">Comptes sur cet ordinateur</div>
      ${st.accounts.map((a) => `<button class="mi ${S.account && a.id === S.account.id ? 'on' : ''}" data-acc="${a.id}"><span class="av sm">${esc(a.name[0]).toUpperCase()}</span>${esc(a.name)}${S.account && a.id === S.account.id ? `<span class="ck">${icon('check')}</span>` : a.hasPassword ? `<span class="k">${icon('lock')}</span>` : ''}</button>`).join('')}
      ${st.accounts.length < st.max ? `<button class="mi" data-a="add">${icon('plus')}Ajouter un compte</button>` : ''}
      <hr><button class="mi" data-a="settings">${icon('settings')}Réglages<span class="k">${key(',')}</span></button><button class="mi" data-a="mods">${icon('brush')}Thème et mods</button><button class="mi" data-a="fabro">${icon('brain')}Mon Fabro</button>
      <hr><button class="mi" data-a="lock">${icon('lock')}Verrouiller</button>`);
    p.classList.add('acct-pop');
    p.onclick = async (e) => {
      const b = e.target.closest('[data-acc],[data-a]'); if (!b) return; p.remove();
      if (b.dataset.acc) { if (b.dataset.acc !== S.account.id) switchTo(st.accounts.find((a) => a.id === b.dataset.acc)); return; }
      const a = b.dataset.a;
      if (a === 'settings') { setTab = 'models'; go('settings'); } else if (a === 'fabro') { setTab = 'fabro'; go('settings'); } else if (a === 'mods') go('mods');
      else if (a === 'lock') { await fabro.host('acct.lock'); location.reload(); } else if (a === 'add') picker(true);
    };
  }
  async function switchTo(a) {
    if (a.hasPassword) return picker(false, a.id);
    const r = await fabro.host('acct.open', { id: a.id }); if (r.ok) location.reload();
  }

  // Account picker (boot with several accounts, lock, add account).
  function picker(add, focusId) {
    fabro.host('acct.status').then((st) => {
      const sc = document.createElement('div'); sc.className = 'scrim picker';
      sc.innerHTML = `<div class="dialog"><div class="hd"><img src="ui/logo.png" style="width:36px;height:36px" alt=""><h3>${add ? 'Ajouter un compte' : 'Qui utilise Fabro ?'}</h3></div>
        ${add ? `<p>Chaque compte a ses chats, sa mémoire et ses réglages. Les modèles sont partagés.</p><input class="search-in" id="nm" placeholder="Prénom" maxlength="40"><input class="search-in" id="pw" type="password" placeholder="Mot de passe (facultatif)">
          <div class="actions"><button class="btn" data-x>Annuler</button><button class="btn pri" data-create>Créer</button></div>`
        : `<div class="list">${st.accounts.map((a) => `<button class="li" data-id="${a.id}" style="width:100%"><span class="av sm">${esc(a.name[0]).toUpperCase()}</span><span>${esc(a.name)}</span><span class="sp"></span>${a.hasPassword ? icon('lock') : ''}</button>`).join('')}</div>
          <div id="pwrow" style="display:none;margin-top:10px"><input class="search-in" id="pw" type="password" placeholder="Mot de passe"><p class="err" id="pwerr"></p></div>
          ${st.accounts.length < st.max ? '<div class="actions" style="margin-top:12px"><button class="btn" data-add>Ajouter un compte</button></div>' : ''}`}</div>`;
      document.body.appendChild(sc);
      let chosen = null;
      const tryOpen = async (id, pw) => {
        const r = await fabro.host(pw == null ? 'acct.open' : 'acct.unlock', { id, password: pw });
        if (r.ok) return location.reload();
        if (r.needPassword) { chosen = id; $('#pwrow', sc).style.display = ''; $('#pw', sc).focus(); return; }
        $('#pwerr', sc).textContent = r.waitMs ? `Trop d'essais. Réessaie dans ${Math.ceil(r.waitMs / 1000)} s.` : 'Mot de passe incorrect.';
      };
      sc.onclick = async (e) => {
        if (e.target.closest('[data-x]')) return sc.remove();
        if (e.target.closest('[data-add]')) { sc.remove(); return picker(true); }
        const li = e.target.closest('[data-id]'); if (li) return tryOpen(li.dataset.id);
        if (e.target.closest('[data-create]')) {
          const name = $('#nm', sc).value.trim(); if (!name) return;
          try { const r = await fabro.host('acct.create', { name, password: $('#pw', sc).value || null }); await fabro.host('acct.open', { id: r.id || (r.account && r.account.id) }); location.reload(); }
          catch (err) { alert(err.message); }
        }
      };
      sc.addEventListener('keydown', (e) => { if (e.key === 'Enter' && chosen) tryOpen(chosen, $('#pw', sc).value); });
      if (focusId) tryOpen(focusId);
    });
  }

  // ── Navigation & events ───────────────────────────────────────────────────
  function go(v) { if (v === 'artifacts' && window.FabroArtifacts) window.FabroArtifacts.close(); S.view = v; if (v !== 'chat') S.conv = null; render(); }
  async function openConv(id) { try { S.conv = await fabro.invoke('conv:get', id); S.project = S.conv.project || null; S.view = 'chat'; render(); } catch (e) { notice(e.message); } }
  async function refreshConvs() { S.convs = await fabro.invoke('conv:list'); paintSide(); }
  function newChat(keepProject) { if (!keepProject) S.project = null; S.conv = null; S.view = 'home'; S.ephemeral = false; render(); }
  async function refreshProjects() { S.projects = await fabro.invoke('projects:list').catch(() => S.projects); }
  const projCtx = () => ({ S, esc, icon, dialog, notice, pop, renderView, newChat, refreshProjects });
  function setSb(v) { S.sb = v; save(); $('.win').dataset.sb = v; paintSide(); paintBar(); } // no rebuild: the panel slides

  document.addEventListener('click', async (e) => {
    const w = e.target.closest('[data-w]');
    if (w && win) { const k = w.dataset.w; if (k === 'min') win.minimize(); else if (k === 'max') win.toggleMaximize(); else win.close(); return; }
    const link = e.target.closest('a[href^="http"]');
    if (link && fabro.tauri) {
      e.preventDefault();
      const ext = e.ctrlKey || e.metaKey || (S.settings.links === 'external');
      if (!ext && S.settings.links !== 'window' && window.FabroPeek) { window.FabroPeek.web(link.href); return; }
      fabro.tauri.core.invoke(ext ? 'open_external' : 'browse_open', { url: link.href, title: link.textContent.trim().slice(0, 80) || undefined }).catch((err) => notice('Lien : ' + err));
      return;
    }
    const t = e.target.closest('[data-act],[data-go],[data-conv],[data-idea],[data-quick],[data-tab],[data-install],[data-hfi],[data-use],[data-set],[data-theme-t],[data-theme-s],[data-pj],[data-pj-open]');
    if (!t) return;
    const a = t.dataset.act;
    if (a === 'hf') {
      const q = $('#hfq').value.trim(); if (!q) return;
      const box = $('#hfres'); box.innerHTML = '<div class="li"><span class="meta">Recherche…</span></div>';
      try {
        const l = await fabro.invoke('models:search', q);
        box.innerHTML = l.map((m) => `<div class="li"><span>${esc(m.repo)}</span><span class="sp"></span><span class="meta">${m.downloads.toLocaleString('fr-FR')} téléchargements</span><span data-prog="${esc(m.repo)}"></span><button class="btn" data-hfi="${esc(m.repo)}">Installer</button></div>`).join('') || '<div class="li"><span class="meta">Rien trouvé.</span></div>';
      } catch (err) { box.innerHTML = `<div class="li"><span class="meta">Hugging Face ne répond pas (${esc(err.message)}).</span></div>`; }
      return;
    }
    if (a === 'rescan') { t.disabled = true; S.others = await fabro.invoke('models:others', true).catch(() => []); notice(S.others.length ? `${S.others.length} modèle(s) trouvé(s).` : 'Aucun modèle trouvé.'); return renderView(); }
    if (a === 'conv-menu') { e.stopPropagation(); return convMenu(t, t.dataset.id || (S.conv && S.conv.id)); }
    if (t.dataset.conv) return openConv(t.dataset.conv);
    if (t.dataset.go) return go(t.dataset.go);
    if (t.dataset.quick) { const q = t.dataset.quick; if (q === 'task') { setTab = 'tasks'; return go('settings'); } S.mode = q; save(); renderView(); setTimeout(() => { const ta = $('#input'); if (ta) ta.focus(); }, 0); return; }
    if (a === 'new-task' || a === 'tasks') { setTab = 'tasks'; return go('settings'); }
    if (t.dataset.idea) { const ta = $('#input'); ta.value = t.dataset.idea + ' : '; ta.focus(); return; }
    if (t.dataset.tab) { setTab = t.dataset.tab; return; }
    if (t.dataset.install) return startInstall(t.dataset.install);
    if (t.dataset.hfi) { const repo = t.dataset.hfi; const lib = window.FabroWhere ? await window.FabroWhere.library() : undefined; if (lib === null) return; t.remove(); try { const id = await fabro.invoke('models:installRepo', repo, lib); S.dl[id] = { key: repo, name: repo.split('/')[1] }; } catch (err) { notice('Téléchargement impossible : ' + err.message); } return; }
    if (t.dataset.use) { S.model = t.dataset.use; save(); return renderView(); }
    if (t.dataset.themeT) { localStorage.setItem('fabro.theme', t.dataset.themeT); applyTheme(); return renderView(); }
    if (t.dataset.themeS != null) { localStorage.setItem('fabro.skin', t.dataset.themeS); applyTheme(); return renderView(); }
    if (a === 'new') return newChat();
    if (a === 'sb-rail') return setSb('rail');
    if (a === 'sb-hide') return setSb('hidden');
    if (a === 'spot') return window.FabroSpot.open();
    if (a === 'down') { const s = $('#scroll'), end = s.scrollHeight - s.clientHeight; if (end - s.scrollTop > 2400) s.scrollTop = end - 900; s.scrollTo({ top: s.scrollHeight, behavior: G && G.calm() ? 'auto' : 'smooth' }); return; }
    if (a === 'sb-full') return setSb('full');
    if (a === 'peek') { if (window.FabroPeek) window.FabroPeek.toggle(); return; }
    if (a === 'eph') { S.ephemeral = !S.ephemeral; t.classList.toggle('on', S.ephemeral); return; }
    if (a === 'send') return sendMsg();
    if (a === 'stop') return fabro.invoke('chat:stop', S.conv.id);
    if (a === 'model-menu') return modelMenu(t);
    if (a === 'mode-menu') return modeMenu(t);
    if (a === 'acct') return acctMenu(t);
    if (a === 'resume') { const r = await fabro.invoke('agent:resume', S.conv.id); if (r.ok) { S.streaming = S.conv.id; const m = S.conv.messages[S.conv.messages.length - 1]; m.content = ''; delete m.error; delete m.stopped; render(); } else if (r.needsInstall) installCard(r.needsInstall); return; }
    if (a === 'debug') return debugDialog(S.conv.messages[+t.dataset.i]);
    if (a === 'rate') { const i = +t.dataset.i, v = +t.dataset.v, m = S.conv.messages[i]; m.rate = m.rate === v ? 0 : v; fabro.invoke('conv:rate', S.conv.id, i, m.rate); renderView(); if (m.rate === -1) feedbackBanner(-1); return; }
    if (a === 'export') { const anon = !$('#exp-raw') || !$('#exp-raw').checked; try { const r = await fabro.invoke('conv:export', S.conv.id, anon); notice(`Exporté dans ${r.dir}`); } catch (err) { notice('Export impossible : ' + err.message); } return; }
    if (a === 'mem-add') { const tx = $('#mem-text').value.trim(); if (!tx) return; await fabro.invoke('mem:add', tx, $('#mem-cat').value); return renderView(); }
    if (a === 'mem-del') { await fabro.invoke('mem:delete', t.dataset.id); return renderView(); }
    if (a === 'mem-edit') { const tx = prompt('Modifier', t.dataset.text); if (tx != null && tx.trim()) { await fabro.invoke('mem:update', t.dataset.id, { text: tx.trim() }); renderView(); } return; }
    if (t.dataset.pj || t.dataset.pjOpen) { window.FabroProjects.click(t, projCtx()); return; }
    if (a === 'pj-clear') { S.project = null; renderView(); return; }
    if (a === 'dictate') { dictate(t); return; }
    if (a === 'attach') { window.FabroAttach.pick().then(addFiles); return; }
    if (a === 'unattach') { S.files.splice(+t.dataset.i, 1); paintFiles(); return; }
    if (a === 'rule') { const i = +t.dataset.i, keep = t.dataset.keep === '1', m = S.conv.messages[i]; fabro.invoke('rules:answer', S.conv.id, i, keep).catch(() => {}); m.rule.answered = keep ? 'kept' : 'refused'; render(); notice(keep ? 'Retenu dans Mon Fabro › Préférences.' : 'D\'accord, je ne le proposerai plus.'); return; }
    if (a === 'copy') { const m = S.conv.messages[+t.dataset.i]; navigator.clipboard.writeText(m.content); notice('Copié.'); }
    if (a === 'edit' || a === 'regen') {
      if (S.streaming && S.conv && S.streaming === S.conv.id) return;
      const i = +t.dataset.i, msgs = S.conv.messages;
      let u = i; if (a === 'regen') { while (u >= 0 && msgs[u].role !== 'user') u--; if (u < 0) return; }
      const text = msgs[u].content;
      if (S.conv.id && !S.conv.ephemeral) await fabro.invoke('conv:truncate', S.conv.id, u).catch(() => {});
      msgs.splice(u);
      if (a === 'regen') { renderView(); sendMsg(text); return; }
      renderView(); const ta = $('#input'); if (ta) { ta.value = text; ta.dispatchEvent(new Event('input')); ta.focus(); }
      return;
    }
  });
  document.addEventListener('change', (e) => { const k = e.target.dataset.set; if (!k) return; S.settings[k] = e.target.checked; fabro.invoke('settings:set', { [k]: e.target.checked }); applyTheme(); });
  const convMenu = (at, id) => window.FabroConvMenu.open(at, id, { S, $, $$, esc, icon, pop, notice, render, paintSide, refreshConvs, refreshProjects, newChat });
  // Right click: our menu on a conversation, the system one where there is text to edit or copy, nothing elsewhere.
  document.addEventListener('contextmenu', (e) => {
    const c = e.target.closest('[data-conv]'); if (c) { e.preventDefault(); return convMenu({ x: e.clientX, y: e.clientY }, c.dataset.conv); }
    if (!e.target.closest('input, textarea, [contenteditable], a, img') && !String(getSelection())) e.preventDefault();
  });
  document.addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('[data-art-open]'); if (!t) return; e.preventDefault(); window.FabroArtifacts.overlay(t.dataset.artOpen, { S, esc, icon, dialog, renderView, notice }); });
  addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); newChat(); }
    else if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); window.FabroSpot.toggle(); }
    else if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); setSb(S.sb === 'hidden' ? 'full' : 'hidden'); }
    else if (mod && e.key === ',') { e.preventDefault(); go('settings'); }
    else if (e.key === 'Escape') $$('.pop,.scrim:not(.picker)').forEach((p) => p.remove());
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  // ── Premier lancement : réglage auto (~20 s) ──
  async function firstRun() {
    const OB = window.FabroOnboarding; const ctx = { S, icon, applyTheme };
    if (OB) await OB.before(ctx);
    const steps = ['Carte graphique et mémoire', 'Vitesse du processeur', 'Vitesse du disque', 'Choix du modèle'];
    const sc = document.createElement('div'); sc.className = 'scrim picker';
    sc.innerHTML = `<div class="dialog fr"><div class="hd"><img src="ui/logo.png" style="width:36px;height:36px" alt=""><h3>Je règle Fabro pour ton ordinateur</h3></div>
      <p>Ça prend une vingtaine de secondes. Rien ne part en ligne.</p><ol class="steps">${steps.map((t, i) => `<li data-s="${i}">${t}</li>`).join('')}</ol></div>`;
    document.body.appendChild(sc);
    const off = fabro.on('firstrun', (d) => { $$('[data-s]', sc).forEach((li) => { const k = +li.dataset.s; li.className = k < d.i ? 'done' : k === d.i ? 'cur' : ''; }); });
    let t;
    try { t = await fabro.invoke('firstrun:run'); } catch (e) { off(); sc.remove(); if (OB) OB.tour(ctx); return; }
    off(); S.settings = await fabro.invoke('settings:get');
    const m = S.models.find((x) => x.key === t.model) || preset(t.model);
    S.model = t.model; save();
    const also = (t.also || []).map((k) => preset(k).name).join(' et ');
    $('.dialog', sc).innerHTML = `<div class="hd">${mico(m.key)}<h3>${esc(m.name)} te va bien</h3></div>
      <dl class="facts"><dt>Carte graphique</dt><dd>${t.gpuGB ? String(t.gpuGB).replace('.', ',') + ' Go utilisables' : 'non utilisée'}</dd><dt>RAM</dt><dd>${String(t.ramGB).replace('.', ',')} Go utilisables</dd>
      <dt>Disque</dt><dd>${t.disk.writeMBs ? t.disk.writeMBs + ' Mo/s' : '?'}${t.slowDisk ? ' · lent' : ''}</dd><dt>Contexte conseillé</dt><dd>${Math.round(t.ctxByModel[m.key] / 1024)} k tokens</dd></dl>
      ${t.slowDisk ? '<p>Ton disque est lent : les petits modèles (Chaton, Chat) se chargeront bien plus vite.</p>' : ''}
      ${also ? `<p>Ton ordinateur peut aussi faire tourner ${esc(also)}. Tu les trouveras dans Réglages › Mes modèles.</p>` : ''}
      <div class="actions"><button class="btn" data-x>Plus tard</button>${m.installed ? '<button class="btn pri" data-x>C\'est parti</button>' : `<button class="btn pri" data-go-install>Installer (${String(m.sizeGB).replace('.', ',')} Go)</button>`}</div>`;
    sc.onclick = (e) => { if (e.target.closest('[data-x]')) { sc.remove(); renderView(); if (OB) OB.tour(ctx); } else if (e.target.closest('[data-go-install]')) { sc.remove(); renderView(); startInstall(m.key); if (OB) OB.tour(ctx); } };
  }

  // ── Mise à jour automatique (signée) ──
  async function checkUpdate() {
    const T = window.__TAURI__; if (!T || !T.event) return;
    let r; try { r = await T.core.invoke('update_check'); } catch { return; }
    if (!r || !r.available) return;
    const bar = document.createElement('div'); bar.className = 'upd';
    bar.innerHTML = `<span class="t">Mise à jour ${esc(r.version)}…</span><span class="p"><i></i></span>`;
    document.body.appendChild(bar);
    T.event.listen('update://progress', (e) => { const { received, total } = e.payload; if (total) $('i', bar).style.width = Math.round(received / total * 100) + '%'; });
    T.event.listen('update://error', () => bar.remove());
    T.event.listen('update://ready', () => {
      bar.innerHTML = `<span class="t">Fabro ${esc(r.version)} est prêt.</span><button class="btn pri">Redémarrer</button><button class="ib" title="Plus tard">${icon('x')}</button>`;
      $('.btn', bar).onclick = () => { if (S.streaming) return notice('Attends la fin de la réponse.'); T.core.invoke('update_install'); };
      $('.ib', bar).onclick = () => bar.remove();
    });
  }

  // ── Boot ──────────────────────────────────────────────────────────────────
  window.FabroUI = { settingsCtx, api: { S, $, $$, esc, icon, mico, pop, notice, render, renderView, setSb, openConv, newChat, applyTheme, save, key, modelMenu: () => { const b = $('[data-act=model-menu]'); if (b) modelMenu(b); } }, refreshSide: () => { if (S.account) render(); }, state: () => S, notice: (t, b) => notice(t, b), dialog: (h, c) => dialog(h, c), go: (v) => { if (v === 'settings' && window.FabroSettings) setTab = window.FabroSettings.tab(); go(v); },
    async start() {
      const st = await fabro.host('acct.status');
      S.account = st.current; S.accounts = st.accounts;
      const init = await fabro.invoke('app:init');
      S.presets = init.presets; S.settings = init.settings;
      if (!S.presets.models.some((m) => m.key === S.model)) S.model = S.presets.default;
      applyTheme();
      [S.convs, S.projects, S.specs] = await Promise.all([fabro.invoke('conv:list'), fabro.invoke('projects:list'), fabro.invoke('specs')]);
      if (G) G.apply(S.settings, S.specs);
      render();
      await loadModels().catch(() => {});
      { const c = $('#st-model'); if (c) c.innerHTML = stModel(); }
      if (!(S.settings.tune && S.settings.tune.done)) firstRun();
      setTimeout(checkUpdate, 4000);
    },
    picker,
  };
})();
