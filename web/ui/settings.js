// Fabro — Réglages. Five groups (Général, IA, Extensions, Automatisation, Système); every page shows the
// essentials, and what needs knowing sits behind « Voir plus de paramètres ».
// Talks to the core only through fabro.invoke; a missing handler falls back to defaults (nothing breaks).
/* global fabro */
(() => {
  let C; // context given by app.js: { S, $, $$, esc, icon, mico, preset, notice, renderView, loadModels, modelsPane, hookSlider, applyTheme, dialog, render }
  const inv = (ch, ...a) => fabro.invoke(ch, ...a);
  const tryInv = async (ch, def, ...a) => { try { const r = await inv(ch, ...a); return r == null ? def : r; } catch { return def; } };
  const set = (patch) => { Object.assign(C.S.settings, patch); return inv('settings:set', patch).catch((e) => C.notice('Réglage non enregistré : ' + e.message)); };
  const more = new Set(); // pages whose advanced block is open

  const NAV = [
    ['Général', [['account', 'user', 'Mon compte'], ['look', 'paint', 'Apparence'], ['chatbar', 'chat', 'Barre de chat']]],
    ['IA', [['models', 'cpu', 'Modèles'], ['agent', 'sparkle', 'Agent'], ['fabro', 'brain', 'Mon Fabro']]],
    ['Extensions', [['connectors', 'plug', 'Connecteurs'], ['skills', 'book', 'Skills'], ['mods', 'puzzle', 'Mods'], ['themes', 'paint', 'Thèmes'], ['mcp', 'box', 'Serveurs MCP']]],
    ['Automatisation', [['tasks', 'clock', 'Tâches automatiques'], ['api', 'server', 'Serveur API'], ['artifacts', 'layers', 'IA dans les artefacts']]],
    ['Système', [['places', 'folder', 'Emplacements'], ['res', 'chart', 'Ressources'], ['adv', 'wrench', 'Avancé']]],
  ];
  const ic = (n, alt) => (C.icon(n) || C.icon(alt || 'dot') || '');

  // ── small building blocks ────────────────────────────────────────────────
  const head = (t, lead) => `<h3>${t}</h3>${lead ? `<p class="lead">${lead}</p>` : ''}`;
  const group = (t, body, extra = '') => `<div class="group">${t ? `<h5>${t}${extra}</h5>` : ''}${body}</div>`;
  const sw = (key, on, label, help) => `<label class="li sw"><span>${label}${help ? `<small class="help">${help}</small>` : ''}</span><span class="sp"></span><input type="checkbox" data-k="${key}" ${on ? 'checked' : ''}><i class="tg"></i></label>`;
  const field = (key, val, label, o = {}) => `<label class="li fld"><span>${label}${o.help ? `<small class="help">${o.help}</small>` : ''}</span><span class="sp"></span>${
    o.options ? `<select data-k="${key}">${o.options.map(([v, l]) => `<option value="${v}" ${String(v) === String(val) ? 'selected' : ''}>${l}</option>`).join('')}</select>`
      : `<input data-k="${key}" type="${o.type || 'text'}" value="${C.esc(val ?? '')}" ${o.min != null ? `min="${o.min}"` : ''} ${o.max != null ? `max="${o.max}"` : ''} ${o.step != null ? `step="${o.step}"` : ''} placeholder="${C.esc(o.ph || '')}" style="width:${o.w || 110}px">`}</label>`;
  const range = (key, val, label, min, max, step, fmt = (v) => v) => `<label class="li rng"><span>${label}</span><span class="sp"></span><input type="range" data-k="${key}" data-num min="${min}" max="${max}" step="${step}" value="${val}"><output>${fmt(val)}</output></label>`;
  const moreBtn = (id, label = 'Voir plus de paramètres') => `<button class="more-btn ${more.has(id) ? 'open' : ''}" data-more="${id}">${ic('down')}${more.has(id) ? 'Moins de paramètres' : label}</button>`;
  const adv = (id, body) => moreBtn(id) + (more.has(id) ? `<div class="adv">${body}</div>` : '');
  const imp = (what, act) => `<button class="btn" data-x="${act}">${ic('upload', 'plus')}Importer ${what}</button>`;
  const get = (path, def) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), C.S.settings) ?? def;

  // ── pages ────────────────────────────────────────────────────────────────
  const P = {};

  P.account = async () => { if (window.FabroCloud) { await window.FabroCloud.refresh(); setTimeout(window.FabroCloud.fillShares, 0); } return head('Mon compte', `${C.esc(C.S.account.name)} · compte local${C.S.account.hasPassword ? ' protégé par un mot de passe' : ''}.`)
    + group('Compte local', `<div class="list"><div class="li"><span>Nom</span><span class="sp"></span><b>${C.esc(C.S.account.name)}</b></div>
      <div class="li"><span>Mot de passe<small class="help">${C.S.account.hasPassword ? 'Demandé à l\'ouverture. Tes clés et secrets sont chiffrés avec.' : 'Aucun : le compte s\'ouvre sans mot de passe.'}</small></span><span class="sp"></span>
        <button class="btn" data-x="pw-set">${C.S.account.hasPassword ? 'Changer' : 'Ajouter'}</button>${C.S.account.hasPassword ? '<button class="btn" data-x="pw-off">Retirer</button>' : ''}</div></div>`)
    + group('Compte Fabro', window.FabroCloud ? window.FabroCloud.box(true) : ''); };

  const glassHelp = () => { const G = window.Glass; if (!G) return ''; const now = { full: 'Liquid Glass', soft: 'flou simple', off: 'aucun' }[G.level()]; return `En ce moment : ${now}. ${get('glass', 'auto') === 'auto' ? 'Choisi selon ta carte graphique, et baissé si le défilement rame.' : ''}${!G.canLens && get('glass', 'auto') === 'full' ? ' Ce système ne sait pas courber la lumière : le flou simple le remplace.' : ''}`; };
  P.look = () => {
    const t = localStorage.getItem('fabro.theme') || 'auto', skin = localStorage.getItem('fabro.skin') || '';
    const opt = (k, v, l, cur) => `<button class="seg-b ${cur === v ? 'on' : ''}" data-look-${k}="${v}">${l}</button>`;
    return head('Apparence')
      + group('Couleurs', `<div class="segs">${opt('t', 'auto', 'Automatique', t)}${opt('t', 'light', 'Clair', t)}${opt('t', 'dark', 'Sombre', t)}</div>`)
      + group('Matière', `<div class="list">${field('glass', get('glass', 'auto'), 'Effet de verre', { options: [['auto', 'Automatique'], ['full', 'Liquid Glass'], ['soft', 'Flou simple'], ['off', 'Aucun']], help: glassHelp() })}${field('winButtons', get('winButtons', 'auto'), 'Boutons de la fenêtre', { options: [['auto', 'Comme le système'], ['mac', 'À gauche, façon Mac'], ['win', 'À droite, façon Windows']] })}</div>`)
      + group('Style', `<div class="segs">${opt('s', '', 'Fabro', skin)}${opt('s', 'cli', 'Terminal (clavier)', skin)}${(get('themes.installed', [])).map((x) => opt('s', 'mod:' + x.id, C.esc(x.name), skin)).join('')}</div><p class="meta">D'autres styles dans Extensions › Thèmes.</p>`)
      + group('Liens', `<div class="list">${field('links', get('links', 'inside'), 'Ouvrir les liens', { options: [['inside', 'Dans le panneau de droite'], ['window', 'Dans une fenêtre Fabro'], ['external', 'Dans mon navigateur']], help: 'Ctrl + clic ouvre toujours dans ton navigateur.' })}</div>`)
      + group('Mouvement', `<div class="list">${field('motionLevel', get('motionLevel', 'normal'), 'Animations', { options: [['off', 'Aucune'], ['calm', 'Discrètes'], ['normal', 'Normales']] })}</div>`)
      + group('', adv('look', `<div class="list">${range('uiScale', get('uiScale', 100), 'Taille de l\'interface', 85, 125, 5, (v) => v + ' %')}
        ${field('fontUi', get('fontUi', ''), 'Police de l\'interface', { ph: 'par défaut', w: 160 })}
        ${field('density', get('density', 'normal'), 'Densité', { options: [['compact', 'Compacte'], ['normal', 'Normale'], ['comfy', 'Aérée']] })}</div>`));
  };

  // Chat bar: live preview, radius, what is shown, which models and in which order.
  const CB_PARTS = [['plus', 'Bouton + (fichiers)'], ['mode', 'Sélecteur de mode'], ['model', 'Sélecteur de modèle'], ['mic', 'Dictée'], ['eph', 'Bouton éphémère'], ['tokens', 'Compteur de tokens']];
  const cb = () => ({ radius: 16, show: { plus: true, mode: true, model: true, mic: true, eph: false, tokens: false }, enter: 'send', maxRows: 12, ...(C.S.settings.chatbar || {}) });
  function cbModels() {
    const all = [...C.S.presets.models.map((m) => ({ key: m.key, name: m.name })), ...(C.S.others || []).map((m) => ({ key: m.key, name: m.name }))];
    const order = (C.S.settings.chatbar && C.S.settings.chatbar.models) || all.map((m) => ({ key: m.key, on: !String(m.key).startsWith('x:') }));
    const known = new Set(order.map((x) => x.key));
    return [...order.filter((x) => all.some((m) => m.key === x.key)), ...all.filter((m) => !known.has(m.key)).map((m) => ({ key: m.key, on: false }))]
      .map((x) => ({ ...x, name: (all.find((m) => m.key === x.key) || {}).name }));
  }
  P.chatbar = () => {
    const c = cb(), ms = cbModels();
    return head('Barre de chat', 'Par défaut, elle reste comme elle est. Change ce que tu veux, l\'aperçu suit.')
      + `<div class="cb-prev" id="cb-prev">${window.FabroChatbar ? window.FabroChatbar.preview(c) : ''}</div>`
      + group('Forme', `<div class="list">${range('chatbar.radius', c.radius, 'Arrondi', 0, 28, 1, (v) => v + ' px')}
        ${field('chatbar.enter', c.enter, 'Touche Entrée', { options: [['send', 'Envoie (Maj+Entrée : nouvelle ligne)'], ['newline', 'Nouvelle ligne (Ctrl+Entrée : envoie)']] })}</div>`)
      + group('Ce qui est affiché', `<div class="list">${CB_PARTS.map(([k, l]) => sw('chatbar.show.' + k, c.show[k], l)).join('')}</div>`)
      + group('Modèles du menu', `<div class="list sortable" id="cb-models">${ms.map((m, i) => `<div class="li" data-i="${i}"><span class="grip" title="Glisser">${ic('grip', 'menu')}</span>${C.mico(m.key, 'sm')}<span>${C.esc(m.name)}</span><span class="sp"></span>
          <button class="ib" data-cbm="up" data-i="${i}" title="Monter" ${i ? '' : 'disabled'}>${ic('up')}</button><button class="ib" data-cbm="down" data-i="${i}" title="Descendre" ${i < ms.length - 1 ? '' : 'disabled'}>${ic('down')}</button>
          <input type="checkbox" data-cbm="on" data-i="${i}" ${m.on ? 'checked' : ''}><i class="tg"></i></div>`).join('')}</div><p class="meta">Seuls les modèles cochés apparaissent dans le menu, dans cet ordre.</p>`)
      + group('', adv('chatbar', `<div class="list">${range('chatbar.maxRows', c.maxRows, 'Hauteur max (lignes)', 3, 30, 1)}
        ${field('chatbar.placeholder', c.placeholder || '', 'Texte d\'invite', { ph: 'Demande ce que tu veux…', w: 220 })}</div>`));
  };

  // Models: the Fabro range + what's on the computer + Hugging Face, then per-model engine settings.
  let modelKey = null;
  P.models = async () => {
    if (modelKey) return P.model(modelKey);
    return C.modelsPane() + group('Attente', `<div class="list">${sw('readAhead', get('readAhead', true), 'Préparer la réponse pendant que tu écris', 'Charge le modèle et relit la conversation dès tes premières lettres. Inactif sur batterie.')}</div>`) + await enginesGroup() + group('llama.cpp', `<div class="list">${field('engine.variant', get('engine.variant', ''), 'Calcul', { options: [['', 'Carte graphique si possible'], ['cpu', 'Processeur seulement']] })}</div>`
        + adv('engine', `<div class="list">${field('engine.idleMinutes', get('engine.idleMinutes', 30), 'Libérer la mémoire après (min sans message)', { type: 'number', min: 1, w: 70 })}
          ${field('engine.extraArgs', get('engine.extraArgs', ''), 'Arguments llama-server pour tous les modèles', { ph: '--prio 1', w: 220 })}</div>`));
  };
  // Moteurs : llama.cpp (intégré), Ollama (option), Strata (bêta, installé et lancé par Fabro).
  async function enginesGroup() {
    const l = await tryInv('engines:status', []);
    const o = l.find((x) => x.id === 'ollama'), st = l.find((x) => x.id === 'strata');
    const state = (x) => `<span class="dot ${x.running ? 'ok' : ''}"></span><span class="meta state">${x.running ? 'En marche' : x.installed ? 'Arrêté' : 'Pas installé'}</span>`;
    let html = `<div class="list"><div class="li"><span><b>llama.cpp</b><small class="help">Intégré. Fait tourner les modèles Fabro et les fichiers GGUF.</small></span><span class="sp"></span><span class="dot ok"></span><span class="meta">Toujours là</span></div>`;
    if (o) html += `<label class="li sw"><span><b>Ollama</b><small class="help">${o.installed ? 'Utilise le serveur Ollama et ses modèles, au lieu de relire leurs fichiers.' : 'Installe Ollama depuis ollama.com pour l\'utiliser ici.'}</small></span><span class="sp"></span>${state(o)}
      <input type="checkbox" data-eng="ollama" ${o.on ? 'checked' : ''} ${o.installed || o.running ? '' : 'disabled'}><i class="tg"></i></label>`;
    if (st) {
      const pick = st.pick ? `${st.pick.family}|${st.pick.model}` : `${st.models[0].family}|${st.models[0].model}`;
      html += `<div class="li col strata"><div class="row-h"><span><b>Strata</b> <span class="tag beta">bêta</span><small class="help">Très gros modèles MoE répartis entre carte graphique, RAM et SSD. Fabro l'installe et le lance lui-même. Projet open source (MIT) sans audit de sécurité externe.</small></span><span class="sp"></span>${state(st)}</div>
        ${st.why ? `<div class="banner warn">${ic('warning')}<span>${C.esc(st.why)}</span></div>` : ''}
        ${!st.installed ? `<div class="row-b"><button class="btn pri" data-x="strata-install">${ic('download')}Installer Strata</button><span class="meta" id="strata-log"></span></div>`
          : `<div class="row-b"><select id="strata-pick">${st.models.map((m) => `<option value="${m.family}|${m.model}" ${pick === `${m.family}|${m.model}` ? 'selected' : ''}>${C.esc(m.name)} — ${C.esc(m.about)}</option>`).join('')}</select>
            <button class="btn" data-x="strata-plan">Taille ?</button>${st.running ? `<button class="btn" data-x="strata-stop">Arrêter</button>` : `<button class="btn pri" data-x="strata-launch">${ic('play')}Télécharger et lancer</button>`}</div>
            <p class="meta" id="strata-log">${st.running ? 'Les modèles Strata sont dans le menu des modèles (« Sur ton ordinateur »).' : ''}</p>`}</div>`;
    }
    return group('Moteurs', html + '</div>') + (window.FabroEnginesMore ? await window.FabroEnginesMore.html() : '');
  }
  P.model = (key) => {
    const m = C.preset(key), cfg = (get('modelCfg', {})[key]) || {};
    const lid = m.localId || ((C.S.models || []).find((x) => x.key === key) || {}).localId; // the installed file, if any
    const v = (k, d) => (cfg[k] ?? d);
    const id = 'model:' + key;
    return `<button class="back" data-model="">${ic('left', 'down')}Modèles</button>`
      + `<div class="mhead">${C.mico(key, 'lg')}<div><h3>${C.esc(m.name)}</h3><p class="lead">${m.base ? 'Basé sur ' + C.esc(m.base) + ' · ' + C.esc(m.license || '') : C.esc(m.source || '')}</p></div></div>`
      + group('Réponses', `<div class="list">${range(`modelCfg.${key}.temp`, v('temp', m.temperature ?? 0.7), 'Température', 0, 2, 0.05, (x) => (+x).toFixed(2))}
        ${m.reasoning ? field(`modelCfg.${key}.reasoning`, v('reasoning', m.reasoning), 'Réflexion', { options: [['low', 'Courte'], ['medium', 'Moyenne'], ['high', 'Longue']] }) : ''}
        <label class="li col"><span>Instructions pour ce modèle<small class="help">Ajoutées au prompt système, seulement pour ce modèle.</small></span><textarea data-k="modelCfg.${key}.system" rows="3" placeholder="Ex. : réponds toujours avec des exemples.">${C.esc(v('system', ''))}</textarea></label></div>`)
      + (m.ext || !lid ? '' : group('Vitesse', `<div data-speed="${C.esc(lid)}"></div>`))
      + (m.ext ? '' : group('Moteur', `<div class="list">${field(`modelCfg.${key}.engine`, v('engine', 'llama'), 'Moteur', { options: [['llama', 'llama.cpp (conseillé)'], ['ik', 'ik_llama.cpp (optimisé)'], ...(m.strata ? [['strata', 'Strata (bêta)']] : [])], help: 'ik_llama.cpp va plus vite sur processeur et quand un gros modèle MoE ne tient pas en entier sur la carte graphique.' + (m.strata ? ' Strata répartit le modèle entre carte graphique, RAM et SSD.' : '') + ' Installe-les dans Modèles › Moteurs.' })}
        <div class="li col" data-drafts="${C.esc(key)}" data-cur="${C.esc(v('draft', ''))}"><span>Turbo<small class="help">Recherche des petits modèles compatibles…</small></span></div></div>`))
      + group('Contexte', `<div class="slider" id="ctx" data-key="${key}" data-native="${m.nativeCtx || 32768}" data-reco="${m.ctx || 8192}"></div>`)
      + group('', adv(id, `<h6>Moteur</h6><div class="list">
          ${field(`modelCfg.${key}.gpuLayers`, v('gpuLayers', ''), 'Couches sur la carte graphique', { type: 'number', ph: 'auto', w: 80, help: 'Vide : calculé pour ta machine.' })}
          ${field(`modelCfg.${key}.threads`, v('threads', ''), 'Threads processeur', { type: 'number', ph: 'auto', w: 80 })}
          ${field(`modelCfg.${key}.batch`, v('batch', ''), 'Batch', { type: 'number', ph: '2048', w: 80 })}
          ${field(`modelCfg.${key}.ubatch`, v('ubatch', ''), 'Micro-batch', { type: 'number', ph: '512', w: 80 })}
          ${field(`modelCfg.${key}.kv`, v('kv', 'auto'), 'Cache KV', { options: [['auto', 'Auto (q8 si ça donne plus de contexte)'], ['f16', 'f16'], ['q8_0', 'q8_0'], ['q4_0', 'q4_0']] })}
          ${sw(`modelCfg.${key}.flash`, v('flash', true), 'Flash attention')}
          ${m.moe ? field(`modelCfg.${key}.moeCpu`, v('moeCpu', 'auto'), 'Experts MoE en RAM', { options: [['auto', 'Auto'], ['0', 'Aucun'], ['all', 'Tous']], help: 'Libère la carte graphique pour le contexte.' }) : ''}
          ${sw(`modelCfg.${key}.mlock`, v('mlock', false), 'Verrouiller en mémoire (mlock)')}</div>
        <h6>Échantillonnage</h6><div class="list">
          ${field(`modelCfg.${key}.topP`, v('topP', ''), 'top_p', { type: 'number', step: 0.05, ph: '0.95', w: 80 })}
          ${field(`modelCfg.${key}.topK`, v('topK', ''), 'top_k', { type: 'number', ph: '40', w: 80 })}
          ${field(`modelCfg.${key}.minP`, v('minP', ''), 'min_p', { type: 'number', step: 0.01, ph: '0.05', w: 80 })}
          ${field(`modelCfg.${key}.repeat`, v('repeat', ''), 'Pénalité de répétition', { type: 'number', step: 0.05, ph: '1.0', w: 80 })}
          ${field(`modelCfg.${key}.seed`, v('seed', ''), 'Graine', { type: 'number', ph: 'aléatoire', w: 90 })}
          ${field(`modelCfg.${key}.maxTokens`, v('maxTokens', ''), 'Longueur max de réponse', { type: 'number', ph: 'illimitée', w: 90 })}</div>
        <h6>Avancé</h6><div class="list">
          ${field(`modelCfg.${key}.args`, v('args', ''), 'Arguments llama-server', { ph: '--rope-scaling yarn', w: 240 })}
          ${field(`modelCfg.${key}.template`, v('template', 'auto'), 'Modèle de chat', { options: [['auto', 'Celui du fichier'], ['chatml', 'ChatML'], ['gemma', 'Gemma'], ['llama3', 'Llama 3']] })}
          <div class="li"><span>Remettre les réglages d'origine</span><span class="sp"></span><button class="btn" data-x="model-reset" data-key="${key}">Réinitialiser</button></div></div>`));
  };

  const sxState = (x) => x.port ? `<span class="dot ok"></span><span class="meta state">En marche</span>`
    : x.state && x.state.status === 'installing' ? `<span class="meta state" id="sx-state">${C.esc(x.state.step || '')} ${Math.round((x.state.progress || 0) * 100)} %</span>`
    : `<span class="dot"></span><span class="meta state" id="sx-state">${x.installed ? 'Arrêté' : x.state && x.state.error ? 'Erreur' : 'Pas installé'}</span>`;
  P.agent = async () => { const sx = await tryInv('searx:status', {}); return head('Agent', 'Comment travaillent les modes Agent Basic et Agent Ultra.')
    + group('Recherche web', `<div class="list"><div class="li"><span><b>SearXNG local</b><small class="help">Moteur de recherche privé, sur ton ordinateur. Fabro l'installe tout seul (Python embarqué, environ 250 Mo). En attendant, la recherche passe par DuckDuckGo.${sx.state && sx.state.error ? '<br>' + C.esc(sx.state.error) : ''}</small></span><span class="sp"></span>${sxState(sx)}
      <button class="btn" data-x="sx-go">${sx.port ? 'Relancer' : sx.installed ? 'Démarrer' : 'Installer'}</button></div>
      ${sw('search.autoInstall', get('search.autoInstall', true), 'Installer SearXNG automatiquement')}
      ${field('search.engine', get('search.engine', 'auto'), 'Moteur', { options: [['auto', 'Auto (SearXNG local, sinon DuckDuckGo)'], ['searxng', 'SearXNG'], ['duckduckgo', 'DuckDuckGo']] })}
      ${field('search.count', get('search.count', 20), 'Résultats par recherche', { type: 'number', min: 5, max: 50, w: 70 })}
      ${field('search.lang', get('search.lang', 'fr'), 'Langue', { options: [['fr', 'Français'], ['en', 'Anglais'], ['all', 'Toutes']] })}</div>`)
    + group('Limites', `<div class="list">${field('agent.basic.secs', get('agent.basic.secs', 180), 'Durée max Agent Basic (s)', { type: 'number', w: 80 })}
      ${field('agent.ultra.mins', get('agent.ultra.mins', 30), 'Durée max Agent Ultra (min)', { type: 'number', w: 80 })}</div>`)
    + group('', adv('agent', `<div class="list">${field('agent.basic.steps', get('agent.basic.steps', 3), 'Étapes max (Basic)', { type: 'number', w: 70 })}
      ${field('agent.ultra.steps', get('agent.ultra.steps', 8), 'Étapes max (Ultra)', { type: 'number', w: 70 })}
      ${field('agent.reads', get('agent.reads', 2), 'Pages lues en entier par recherche', { type: 'number', w: 70 })}
      ${field('agent.ultra.sources', get('agent.ultra.sources', 2), 'Sources par fait important (Ultra)', { type: 'number', w: 70 })}
      ${sw('agent.subagents', get('agent.subagents', true), 'Sous-agents (Ultra)', 'L\'exécutant peut confier des sous-questions à des sous-agents qui repartent d\'un contexte neuf.')}
      ${field('agent.rounds', get('agent.rounds', 1), 'Tours de relecture (Basic)', { type: 'number', w: 70 })}
      ${field('search.searxngUrl', get('search.searxngUrl', ''), 'Adresse SearXNG', { ph: 'http://127.0.0.1:8888', w: 200 })}</div>`)); };

  // Extensions: list + Importer, same pattern for skills, mods, themes, MCP.
  async function extPage(kind, title, lead, actions) {
    const l = await tryInv(kind + ':list', []);
    const rows = l.map((x) => `<div class="li">${ic(x.icon || 'puzzle')}<span><b>${C.esc(x.name)}</b>${x.desc ? `<small class="help">${C.esc(x.desc)}</small>` : ''}</span><span class="sp"></span>${x.source ? `<span class="meta">${C.esc(x.source)}</span>` : ''}
      <input type="checkbox" data-ext="${kind}" data-id="${C.esc(x.id)}" ${x.enabled !== false ? 'checked' : ''}><i class="tg"></i>${kind === 'mods' ? `<button class="ib" data-cloud-pub="${kind}" data-id="${C.esc(x.id)}" data-name="${C.esc(x.name)}" title="Publier">${ic('share')}</button>` : ''}<button class="ib" data-ext-del="${kind}" data-id="${C.esc(x.id)}" title="Retirer">${ic('trash')}</button></div>`).join('');
    return head(title, lead) + `<div class="row-b">${actions}</div>`
      + group('Installés', `<div class="list">${rows || '<div class="li"><span class="meta">Rien pour l\'instant.</span></div>'}</div>`);
  }
  P.skills = () => extPage('skills', 'Skills', 'Des savoir-faire que l\'IA charge quand une demande en a besoin (format SKILL.md, compatible Claude Code).',
    `${imp('un skill (SKILL.md)', 'skill-file')}<button class="btn" data-x="skill-url">${ic('link')}Depuis une adresse</button>`);
  P.mods = () => extPage('mods', 'Mods', 'Des ajouts à l\'interface et à l\'IA. Un mod importé ne fait rien tant que tu ne l\'actives pas.',
    `${imp('un mod (.json, .css, .js)', 'mod-file')}<button class="btn" data-x="mod-link">${ic('link')}Importer depuis un lien</button>`);
  P.themes = async () => {
    const l = await tryInv('themes:list', []);
    const cur = localStorage.getItem('fabro.skin') || '';
    const card = (id, name, sw1, sw2, sw3) => `<button class="theme-card ${cur === id ? 'on' : ''}" data-look-s="${id}"><span class="sw"><i style="background:${sw1}"></i><i style="background:${sw2}"></i><i style="background:${sw3}"></i></span><b>${C.esc(name)}</b></button>`;
    return head('Thèmes', 'Un thème change les couleurs, la police et les formes. Les thèmes sont des mods.')
      + `<div class="row-b">${imp('un thème (.json, .css)', 'theme-file')}<button class="btn" data-x="mod-link">${ic('link')}Importer depuis un lien</button></div>`
      + group('Galerie', `<div class="themes">${card('', 'Fabro', '#f7f5f0', '#efece5', '#bf5b30')}${card('cli', 'Terminal', '#0f1115', '#1a1d23', '#7ee787')}${card('halloween', 'Halloween', '#1b1320', '#2a1d30', '#f28b30')}${l.map((t) => card('mod:' + t.id, t.name, t.colors[0], t.colors[1], t.colors[2])).join('')}</div>`)
      + (l.length ? group('Mes thèmes importés', `<div class="list">${l.map((t) => `<div class="li"><span>${C.esc(t.name)}</span><span class="sp"></span><button class="btn" data-cloud-pub="themes" data-id="${C.esc(t.id)}" data-name="${C.esc(t.name)}">Publier</button><button class="ib" data-ext-del="themes" data-id="${C.esc(t.id)}" title="Retirer">${ic('trash')}</button></div>`).join('')}</div>`) : '');
  };
  // Catalogue : 20 serveurs connus, un clic pour ajouter ou se connecter.
  async function mcpCatalog() {
    const l = await tryInv('mcp:catalog', []); if (!l.length) return '';
    const btn = (c) => c.connected && c.auth !== 'none' ? `<span class="ok">${ic('check')}Connecté</span><button class="btn" data-x="mcp-logout" data-id="${c.id}">Déconnecter</button>`
      : c.added && c.auth === 'none' ? `<span class="ok">${ic('check')}Ajouté</span>`
      : c.auth === 'none' ? `<button class="btn" data-x="mcp-cat-add" data-id="${c.id}">Ajouter</button>`
      : c.auth === 'token' ? `<button class="btn" data-x="mcp-token" data-id="${c.id}">Ajouter un jeton</button>`
      : `<button class="btn pri" data-x="mcp-login" data-id="${c.id}">Se connecter</button>`;
    return group('Catalogue', `<p class="help">Sans compte : ajout direct. Avec compte : la page de connexion du service s'ouvre dans ton navigateur, Fabro ne voit jamais ton mot de passe.</p>
      <div class="mcp-cat">${l.map((c) => `<div class="mc ${c.connected ? 'on' : ''}"><div class="mc-h"><span class="mc-ic">${C.esc(c.name[0])}</span><span><b>${C.esc(c.name)}</b><small>${C.esc(c.cat)} · ${c.auth === 'none' ? 'sans compte' : c.auth === 'token' ? 'jeton' : 'connexion'}</small></span></div>
        <p>${C.esc(c.d)}</p><div class="mc-f" data-mcf="${c.id}">${btn(c)}</div></div>`).join('')}</div>`);
  }
  P.mcp = async () => {
    const l = await tryInv('mcp:list', []);
    return head('Serveurs MCP', 'Des outils externes que les modes Agent peuvent utiliser (fichiers, GitHub, bases de données…). Un serveur ne démarre que si tu l\'actives.')
      + `<div class="row-b"><button class="btn" data-x="mcp-add">${ic('plus')}Ajouter un serveur</button>${imp('un mcp.json (Claude, Cursor, VS Code…)', 'mcp-file')}</div>`
      + await mcpCatalog()
      + group('Serveurs', `<div class="list">${l.map((x) => `<div class="li"><span class="dot ${x.status === 'ok' ? 'ok' : x.status === 'error' ? 'err' : ''}"></span><span><b>${C.esc(x.name)}</b><small class="help">${x.status === 'error' ? C.esc(x.error || 'erreur') : `${x.tools || 0} outils · ${C.esc(x.type || 'stdio')}`}</small></span><span class="sp"></span><button class="btn" data-x="mcp-check" data-id="${C.esc(x.id)}">Tester</button><button class="ib" data-ext-del="mcp" data-id="${C.esc(x.id)}" title="Retirer">${ic('trash')}</button><input type="checkbox" data-ext="mcp" data-id="${C.esc(x.id)}" ${x.enabled !== false ? 'checked' : ''}><i class="tg"></i></div>`).join('') || '<div class="li"><span class="meta">Aucun serveur.</span></div>'}</div>`)
;
  };

  P.tasks = async () => {
    const l = await tryInv('tasks:list', []);
    const when = (t) => t.every === 'day' ? `Chaque jour à ${t.at}` : t.every === 'week' ? `Le ${t.days} à ${t.at}` : t.every === 'min' ? `Toutes les ${t.n} min` : `Le ${t.at}`;
    return head('Tâches automatiques', 'Des demandes que Fabro fait seul, à heure fixe. Le résultat arrive dans un chat et en notification. Fabro doit être ouvert.')
      + `<div class="row-b"><button class="btn pri" data-x="task-new">${ic('plus')}Nouvelle tâche</button></div>`
      + group('Planifiées', `<div class="list">${l.map((t) => `<div class="li"><span class="mode-pill">${t.mode === 'ultra' ? 'Ultra' : t.mode === 'basic' ? 'Basic' : 'Chat'}</span><span><b>${C.esc(t.name)}</b><small class="help">${when(t)} · prochaine : ${C.esc(t.next || '—')}</small></span><span class="sp"></span>
        <button class="btn" data-x="task-run" data-id="${t.id}">Lancer</button><button class="ib" data-x="task-edit" data-id="${t.id}" title="Modifier">${ic('edit')}</button><button class="ib" data-ext-del="tasks" data-id="${t.id}" title="Supprimer">${ic('trash')}</button><input type="checkbox" data-ext="tasks" data-id="${t.id}" ${t.enabled !== false ? 'checked' : ''}><i class="tg"></i></div>`).join('') || '<div class="li"><span class="meta">Aucune tâche.</span></div>'}</div>`)
      + group('', adv('tasks', `<div class="list">${sw('tasks.catchUp', get('tasks.catchUp', false), 'Rattraper les tâches manquées au démarrage')}
        ${field('tasks.maxParallel', get('tasks.maxParallel', 1), 'Tâches en même temps', { type: 'number', min: 1, max: 4, w: 70 })}</div>`));
  };

  P.api = async () => {
    if (!get('api.key.value', '')) { await tryInv('api:key', null); C.S.settings = await tryInv('settings:get', C.S.settings); }
    const st = await tryInv('api:status', { running: false, port: get('api.port', 11435), requests: 0 });
    const port = get('api.port', 11435);
    return head('Serveur API', 'Fabro sert tes modèles avec une API compatible OpenAI : scripts, bots, autres apps.')
      + `<div class="api-state ${st.running ? 'on' : ''}"><span class="dot ${st.running ? 'ok' : ''}"></span><b>${st.running ? 'En marche' : 'Arrêté'}</b><span class="meta">${st.running ? `http://127.0.0.1:${port}/v1 · ${st.requests} requêtes` : ''}</span><span class="sp"></span><button class="btn ${st.running ? '' : 'pri'}" data-x="${st.running ? 'api-stop' : 'api-start'}">${st.running ? 'Arrêter' : 'Démarrer'}</button></div>`
      + group('Réglages', `<div class="list">${field('api.port', port, 'Port', { type: 'number', w: 90 })}
        ${sw('api.auto', get('api.auto', false), 'Démarrer avec Fabro')}
        ${sw('api.key.on', get('api.key.on', true), 'Clé obligatoire', 'Les apps doivent envoyer la clé dans l\'en-tête Authorization.')}
        <div class="li"><span>Clé</span><span class="sp"></span><code class="key">${C.esc(get('api.key.value', '—'))}</code><button class="ib" data-x="api-copy" title="Copier">${ic('copy')}</button><button class="btn" data-x="api-key">Nouvelle clé</button></div></div>`)
      + group('Modèles servis', `<div class="list">${[...C.S.presets.models, ...(C.S.others || [])].map((m) => sw('api.models.' + m.key, get('api.models.' + m.key, m.key !== 'lion' && !String(m.key).startsWith('x:')), C.esc(m.name), 'Nom dans l\'API : ' + (String(m.key).startsWith('x:') ? 'local-…' : 'fabro-' + m.key))).join('')}</div><p class="meta">Après un changement, arrête puis redémarre le serveur.</p>`)
      + group('Essayer', `<pre class="code">curl http://127.0.0.1:${port}/v1/chat/completions \\
  -H "Authorization: Bearer $FABRO_KEY" -H "Content-Type: application/json" \\
  -d '{"model":"fabro-chat","messages":[{"role":"user","content":"Bonjour"}]}'</pre>`)
      + group('', adv('api', `<div class="list">${sw('api.lan', get('api.lan', false), 'Ouvrir au réseau local', 'Attention : les autres appareils du réseau pourront l\'utiliser.')}
        ${field('api.cors', get('api.cors', ''), 'Origines autorisées (CORS)', { ph: '*', w: 200 })}
</div>`));
  };

  P.artifacts = () => head('IA dans les artefacts', 'Tes apps et pages créées par Fabro peuvent appeler l\'IA locale : un quiz qui corrige, un tableau qui résume…')
    + group('', `<div class="list">${sw('artifactsAI.on', get('artifactsAI.on', true), 'Autoriser les artefacts à utiliser l\'IA')}
      ${field('artifactsAI.model', get('artifactsAI.model', 'chat'), 'Modèle utilisé', { options: C.S.presets.models.map((m) => [m.key, m.name]) })}
      ${field('artifactsAI.perMin', get('artifactsAI.perMin', 20), 'Appels max par minute', { type: 'number', w: 70 })}
      ${sw('artifactsAI.ask', get('artifactsAI.ask', true), 'Demander la première fois pour chaque artefact')}</div>`)
    + group('Dans le code d\'un artefact', `<pre class="code">const r = await fabro.ai.chat([{ role: 'user', content: 'Corrige : ' + reponse }]);
fabro.ai.stream(messages, (mot) => sortie.textContent += mot);</pre>`)
    + group('', adv('artifacts', `<div class="list">${field('artifactsAI.maxTokens', get('artifactsAI.maxTokens', 1024), 'Longueur max d\'une réponse', { type: 'number', w: 80 })}</div>`));

  // ── render + events ──────────────────────────────────────────────────────
  let tab = 'models';
  async function render(el, ctx, t) {
    C = ctx; if (t) tab = t;
    el.innerHTML = `<div class="set"><nav><label class="set-q">${ic('search')}<input id="set-q" placeholder="Rechercher" spellcheck="false" autocomplete="off"></label><div class="set-nav">${NAV.map(([g, items]) => `<div class="ng">${g}</div>${items.map(([k, i, l]) => `<button class="row ${tab === k ? 'on' : ''}" data-tab="${k}">${ic(i, 'dot')}<span>${l}</span></button>`).join('')}`).join('')}</div></nav><div class="sbody" id="sbody"><div class="spin"></div></div></div>`;
    hookSearch(); await page();
  }
  // Une seule page à la fois : un clic rapide sur un autre onglet annule l'affichage de la précédente (pas de course),
  // une erreur affiche un message et « Réessayer » au lieu d'une page vide, et un nouveau rendu du même onglet garde
  // le défilement sans rejouer l'animation.
  // Search: every page is drawn once out of sight and its labels are read, so the index can never be out of date.
  let goal = null, idx = null;
  function index() {
    return (idx = idx || (async () => {
      if (!C) C = window.FabroUI.settingsCtx(); const out = [], key = modelKey; modelKey = null;
      for (const [, items] of NAV) for (const [t, i, l] of items) {
        const box = document.createElement('div');
        try {
          const job = ['fabro', 'res', 'adv'].includes(t) && C.legacy ? C.legacy(t, box) : Promise.resolve((P[t] || (window.FabroPages || {})[t] || (() => ''))(C, { head, group, sw, field, adv: (_id, b) => `<div class="adv">${b}</div>`, ic, get, tryInv, inv })).then((h) => { box.innerHTML = h; });
          await Promise.race([job, new Promise((r) => setTimeout(r, 1500))]);
        } catch { /* a page that cannot be drawn is only missing from the search */ }
        const seen = new Set([l]); out.push({ tab: t, icon: i, page: 'Réglages', label: l, help: '' });
        for (const e of box.querySelectorAll('.li > span:first-child, .group > h5')) { const h = e.querySelector('small'), help = h ? h.textContent.trim() : ''; const label = [...e.childNodes].filter((n) => n.nodeType === 3 || n.nodeName === 'B').map((n) => n.textContent).join(' ').trim(); if (label.length > 2 && label.length < 60 && !seen.has(label)) { seen.add(label); out.push({ tab: t, icon: i, page: l, label, help }); } }
      }
      modelKey = key; return out;
    })());
  }
  function hookSearch() {
    const q = C.$('#set-q'), nav = C.$('.set-nav'); if (!q) return; const html = nav.innerHTML; const n = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    q.onfocus = () => index(); let hits = [], sel = 0;
    const draw = async () => {
      const w = n(q.value.trim()); if (!w) { nav.innerHTML = html; C.$$('.set nav .row').forEach((r) => r.classList.toggle('on', r.dataset.tab === tab)); hits = []; return; }
      const l = await index(); if (n(q.value.trim()) !== w) return; const rank = (x) => (n(x.label).startsWith(w) ? 0 : n(x.label).includes(w) ? 1 : 2);
      hits = l.filter((x) => w.split(/\s+/).every((p) => n(x.label + ' ' + x.page + ' ' + x.help).includes(p))).sort((a, b) => rank(a) - rank(b)).slice(0, 14); sel = 0;
      nav.innerHTML = hits.map((x, i) => `<button class="hit ${i ? '' : 'sel'}" data-hit="${i}">${C.esc(x.label)}<small>${C.esc(x.page)}</small></button>`).join('') || '<p class="meta" style="padding:8px">Aucun réglage trouvé.</p>';
    };
    const pick = (i) => { const h = hits[i]; if (!h) return; tab = h.tab; modelKey = null; goal = h.label; page(); };
    q.oninput = draw; nav.onclick = (e) => { const b = e.target.closest('[data-hit]'); if (b) pick(+b.dataset.hit); };
    q.onkeydown = (e) => { if (e.key === 'Enter') pick(sel); else if (e.key === 'Escape' && q.value) { e.stopPropagation(); q.value = ''; draw(); } else if (/^Arrow(Up|Down)$/.test(e.key) && hits.length) { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; C.$$('.hit', nav).forEach((b, i) => b.classList.toggle('sel', i === sel)); } };
  }
  // Arriving from a search: open the folded block if needed, scroll to the line, light it up.
  function reach(b) {
    const g = goal; if (!g) return; const find = () => [...b.querySelectorAll('.li, .group > h5')].find((e) => (e.matches('.li') ? e.querySelector('span') || e : e).textContent.trim().startsWith(g));
    let e = find(); const m = !e && b.querySelector('.more-btn:not(.open)'); if (m) { more.add(m.dataset.more); return page(); } goal = null;
    if (e) { e.scrollIntoView({ block: 'center' }); e.classList.add('flash'); setTimeout(() => e.classList.remove('flash'), 1700); }
  }
  let seq = 0, shown = '';
  async function page() {
    const b = C.$('#sbody'); if (!b) return;
    const my = ++seq, same = shown === tab + ':' + (modelKey || ''), top = b.scrollTop;
    try {
      if (tab === 'models' && !modelKey) await C.loadModels();
      if (my !== seq) return;
      if (['fabro', 'res', 'adv'].includes(tab) && C.legacy) { await C.legacy(tab, b); shown = tab; reach(b); if (window.Glass) window.Glass.pill(b); return; }
      const fn = P[tab] || (window.FabroPages || {})[tab]; const html = fn ? await fn(C, { head, group, sw, field, adv, ic, get, tryInv, inv }) : '';
      if (my !== seq || !b.isConnected) return;
      b.innerHTML = html;
      if (same) b.scrollTop = top; else { b.scrollTop = 0; b.classList.remove('in'); void b.offsetWidth; b.classList.add('in'); }
      shown = tab + ':' + (modelKey || '');
      if (C.$('#ctx')) C.hookSlider();
      reach(b); if (window.Glass) window.Glass.pill(b);
    } catch (err) {
      if (my !== seq) return;
      b.innerHTML = `<div class="banner warn">${ic('warn', 'dot')}<span>Cette page n'a pas pu s'afficher : ${C.esc(err && err.message || String(err))}</span><button class="btn" data-x="page-retry">Réessayer</button></div>`;
      shown = '';
    }
  }
  function setPath(path, val) {
    const keys = path.split('.'); const top = keys[0];
    const obj = JSON.parse(JSON.stringify(C.S.settings[top] ?? {}));
    if (keys.length === 1) return set({ [top]: val });
    let o = obj; for (const k of keys.slice(1, -1)) o = o[k] = (o[k] && typeof o[k] === 'object') ? o[k] : {};
    o[keys[keys.length - 1]] = val; return set({ [top]: obj });
  }
  function refreshPreview() { const p = C.$('#cb-prev'); if (p && window.FabroChatbar) p.innerHTML = window.FabroChatbar.preview(cb()); }

  document.addEventListener('input', (e) => {
    const t = e.target; if (!t.closest || !t.closest('#sbody')) return;
    if (t.type === 'range') { const o = t.parentNode.querySelector('output'); if (o) o.textContent = /temp/.test(t.dataset.k) ? (+t.value).toFixed(2) : t.value + (/radius/.test(t.dataset.k) ? ' px' : /uiScale/.test(t.dataset.k) ? ' %' : ''); if (t.dataset.k === 'chatbar.radius') { C.S.settings.chatbar = { ...cb(), radius: +t.value }; refreshPreview(); } }
  });
  document.addEventListener('change', (e) => {
    const t = e.target; if (!t.closest || !t.closest('#sbody')) return;
    if (t.dataset.k) {
      const val = t.type === 'checkbox' ? t.checked : t.type === 'number' || t.dataset.num != null ? (t.value === '' ? null : +t.value) : t.value;
      setPath(t.dataset.k, val).catch((err) => C.notice('Réglage non enregistré : ' + err.message)).then(() => { refreshPreview(); if (/^(motionLevel|uiScale|density|fontUi)$/.test(t.dataset.k)) C.applyTheme();
        if (t.dataset.k === 'glass') { window.Glass.uncap(); C.applyTheme(); page(); } if (t.dataset.k === 'winButtons') window.FabroUI.refreshSide(); });
    }
    if (t.dataset.cbm === 'on') { const l = cbModels(); l[+t.dataset.i].on = t.checked; setPath('chatbar.models', l.map(({ key, on }) => ({ key, on }))); }
    if (t.dataset.ext) inv(t.dataset.ext + ':toggle', t.dataset.id, t.checked).catch(() => {});
    if (t.dataset.eng) inv('engines:set', t.dataset.eng, t.checked).then(async () => { C.S.others = await inv('models:others', true).catch(() => C.S.others); page(); }).catch((err) => C.notice(err.message));
  });
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tab],[data-more],[data-model],[data-cbm],[data-x],[data-look-t],[data-look-s],[data-ext-del]');
    if (!t || !t.closest('.set')) return;
    if (t.dataset.tab) { tab = t.dataset.tab; modelKey = null; C.$$('.set nav .row').forEach((r) => r.classList.toggle('on', r.dataset.tab === tab)); return page(); }
    if (t.dataset.more) { more.has(t.dataset.more) ? more.delete(t.dataset.more) : more.add(t.dataset.more); return page(); }
    if (t.dataset.model != null) { modelKey = t.dataset.model || null; return page(); }
    if (t.dataset.cbm === 'up' || t.dataset.cbm === 'down') {
      const l = cbModels(), i = +t.dataset.i, j = t.dataset.cbm === 'up' ? i - 1 : i + 1; [l[i], l[j]] = [l[j], l[i]];
      await setPath('chatbar.models', l.map(({ key, on }) => ({ key, on }))); return page();
    }
    if (t.dataset.lookT != null) { localStorage.setItem('fabro.theme', t.dataset.lookT); C.applyTheme(); return page(); }
    if (t.dataset.lookS != null) { localStorage.setItem('fabro.skin', t.dataset.lookS); C.applyTheme(); return page(); }
    if (t.dataset.extDel) { await inv(t.dataset.extDel + ':remove', t.dataset.id).catch(() => {}); return page(); }
    const x = t.dataset.x;
    if (x === 'model-reset') { const c = { ...get('modelCfg', {}) }; delete c[t.dataset.key]; await set({ modelCfg: c }); return page(); }
    if (x === 'api-start' || x === 'api-stop') { try { await inv(x.replace('-', ':')); } catch (err) { C.notice('Serveur API : ' + err.message); } return page(); }
    if (x === 'strata-install') {
      const ok = await new Promise((res) => { const d = C.dialog(`<h3>Installer Strata (bêta) ?</h3><p>Fabro va télécharger Strata (environ 100 Mo) depuis son dépôt GitHub officiel. C'est un projet open source (MIT) qui n'a pas eu d'audit de sécurité externe. Les modèles, eux, font de 10 à 70 Go.</p><div class="row-b end"><button class="btn" data-no>Annuler</button><button class="btn pri" data-yes>Installer</button></div>`);
        d.addEventListener('click', (e) => { if (e.target.closest('[data-yes]')) { d.remove(); res(true); } else if (e.target.closest('[data-no]') || e.target === d) { d.remove(); res(false); } }); });
      if (!ok) return;
      t.disabled = true; try { await inv('engines:install', 'strata'); C.notice('Strata est installé. Choisis un modèle.'); } catch (err) { C.notice('Strata : ' + err.message); } return page();
    }
    if (x === 'strata-plan' || x === 'strata-launch') {
      const [family, model] = C.$('#strata-pick').value.split('|'); const log = C.$('#strata-log');
      if (x === 'strata-plan') { log.textContent = 'Calcul…'; try { const p = await inv('engines:strataPlan', { family, model }); log.textContent = `${p.title} : ${String(p.gb).replace('.', ',')} Go à télécharger.${p.warnings.length ? ' ' + p.warnings.join(' ') : ''}`; } catch (err) { log.textContent = err.message; } return; }
      t.disabled = true; log.textContent = 'Préparation… (le premier lancement télécharge le moteur et le modèle)';
      try { await inv('engines:strataLaunch', { family, model }); C.S.others = await inv('models:others', true).catch(() => C.S.others); C.notice('Strata est lancé. Son modèle est dans le menu des modèles.'); } catch (err) { C.notice(err.message.slice(0, 300)); }
      return page();
    }
    if (x === 'pw-set' || x === 'pw-off') {
      const has = !!C.S.account.hasPassword, off = x === 'pw-off';
      const d = C.dialog(`<h3>${off ? 'Retirer le mot de passe' : has ? 'Changer le mot de passe' : 'Ajouter un mot de passe'}</h3>
        ${has ? '<input class="search-in" type="password" id="pw-cur" placeholder="Mot de passe actuel">' : ''}
        ${off ? '' : '<input class="search-in" type="password" id="pw-new" placeholder="Nouveau mot de passe" style="margin-top:8px"><input class="search-in" type="password" id="pw-new2" placeholder="Encore une fois" style="margin-top:8px">'}
        <p class="err" id="pw-err"></p><div class="row-b end"><button class="btn" data-no>Annuler</button><button class="btn pri" data-yes>${off ? 'Retirer' : 'Enregistrer'}</button></div>`);
      d.addEventListener('click', async (e) => {
        if (e.target.closest('[data-no]')) return d.remove();
        if (!e.target.closest('[data-yes]')) return;
        const v = (id) => (d.querySelector(id) || {}).value || '', err = d.querySelector('#pw-err');
        if (!off && !v('#pw-new')) { err.textContent = 'Écris un mot de passe.'; return; }
        if (!off && v('#pw-new') !== v('#pw-new2')) { err.textContent = 'Les deux mots de passe sont différents.'; return; }
        const r = await fabro.host('acct.setPassword', { current: v('#pw-cur'), next: off ? null : v('#pw-new') }).catch((er) => ({ ok: false, error: er.message }));
        if (!r.ok) { err.textContent = r.wait ? `Trop d'essais. Réessaie dans ${Math.ceil(r.wait / 1000)} s.` : 'Mot de passe actuel incorrect.'; return; }
        d.remove(); C.S.account.hasPassword = r.hasPassword; C.notice(r.hasPassword ? 'Mot de passe enregistré.' : 'Mot de passe retiré.'); page();
      });
      return;
    }
    if (x === 'sx-go') { t.disabled = true; t.textContent = 'Patiente…'; const port = await inv(t.textContent && C.$('#sx-state') ? 'searx:ensure' : 'searx:restart').catch((err) => { C.notice(err.message); return null; }); C.notice(port ? 'SearXNG est prêt.' : 'SearXNG n\'a pas démarré. La recherche passe par DuckDuckGo.'); return page(); }
    if (x === 'strata-stop') { await inv('engines:stop', 'strata').catch(() => {}); return page(); }
    if (x === 'mod-link') {
      const u = prompt('Adresse du mod ou du thème (fabro.ufstudios.eu/s/…)'); if (!u) return;
      try { const r = await inv('share:importLink', u.trim()); await inv('ext:import', r.kind, r.file); C.notice(r.kind === 'themes' ? 'Thème ajouté à la galerie.' : 'Mod importé. Active-le pour l\'utiliser.'); if (window.FabroMods) window.FabroMods.apply(); }
      catch (err) { C.notice(err.message); }
      return page();
    }
    if (x === 'task-new') return window.FabroTasks.editor(C, null, page);
    if (x === 'task-run') { const r = await inv('tasks:run', t.dataset.id).catch((err) => ({ message: err.message })); C.notice(r.message); return; }
    if (x === 'task-edit') { const l = await tryInv('tasks:list', []); return window.FabroTasks.editor(C, l.find((k) => k.id === t.dataset.id), page); }
    const FILES = { 'skill-file': ['skills', '.md,.markdown,.txt'], 'mod-file': ['mods', '.json,.css,.js'], 'theme-file': ['themes', '.json,.css'], 'mcp-file': ['mcp', '.json'] };
    try {
      if (FILES[x]) {
        const f = await window.FabroPick(FILES[x][1]); if (!f) return;
        const r = await inv('ext:import', FILES[x][0], f); C.notice(r.message);
        if (FILES[x][0] === 'themes' || FILES[x][0] === 'mods') C.applyTheme();
        return page();
      }
      if (x === 'skill-url') {
        const d = C.dialog(`<h3>Skill depuis une adresse</h3><p>Lien vers un fichier SKILL.md (GitHub ou autre).</p><input class="hfq" id="sk-url" placeholder="https://github.com/…/SKILL.md" style="width:100%"><div class="row-b end"><button class="btn pri" id="sk-go">Importer</button></div>`);
        d.querySelector('#sk-go').onclick = async () => { try { const r = await inv('ext:skill-url', d.querySelector('#sk-url').value.trim()); d.remove(); C.notice(r.message); page(); } catch (err) { C.notice(err.message); } };
        return;
      }
      if (x === 'mcp-add') {
        const d = C.dialog(`<h3>Ajouter un serveur MCP</h3>
          <label class="fl">Nom<input id="mc-name" placeholder="fichiers"></label>
          <label class="fl">Commande (serveur local)<input id="mc-cmd" placeholder="npx -y @modelcontextprotocol/server-filesystem C:\\Users\\toi\\Documents"></label>
          <label class="fl">ou adresse (serveur HTTP)<input id="mc-url" placeholder="https://…/mcp"></label>
          <div class="row-b end"><button class="btn pri" id="mc-go">Ajouter</button></div>`, 'wide');
        d.querySelector('#mc-go').onclick = async () => {
          const q = (s) => d.querySelector(s).value.trim(); const parts = q('#mc-cmd').match(/"[^"]*"|\S+/g) || [];
          const c = q('#mc-url') ? { url: q('#mc-url') } : { command: (parts[0] || '').replace(/"/g, ''), args: parts.slice(1).map((a) => a.replace(/^"|"$/g, '')) };
          try { const r = await inv('ext:mcp-add', { mcpServers: { [q('#mc-name') || 'serveur']: c } }); d.remove(); C.notice(r.message); page(); } catch (err) { C.notice(err.message); }
        };
        return;
      }
      if (x === 'page-retry') return page();
      if (x === 'mcp-cat-add') { await inv('mcp:catalog-add', t.dataset.id); C.notice('Serveur ajouté. Ses outils sont proposés aux modes Agent.'); return page(); }
      if (x === 'mcp-logout') { await inv('mcp:logout', t.dataset.id); return page(); }
      if (x === 'mcp-login' || x === 'mcp-token') {
        let token = '';
        if (x === 'mcp-token') {
          const c = (await tryInv('mcp:catalog', [])).find((y) => y.id === t.dataset.id) || {};
          token = await new Promise((ok) => { const d = C.dialog(`<div class="hd"><b>${C.esc(c.name)} : jeton</b></div><p class="help">${C.esc(c.tokenHelp || '')}</p>
            <input class="in" type="password" id="mcp-tok" placeholder="Colle ton jeton"><div class="row-b end"><button class="btn" data-tok="open">Créer un jeton</button><span class="sp"></span><button class="btn" data-tok="no">Annuler</button><button class="btn pri" data-tok="ok">Enregistrer</button></div>`);
            d.addEventListener('click', (ev) => { const b = ev.target.closest('[data-tok]'); if (!b) return; if (b.dataset.tok === 'open') return fabro.tauri.core.invoke('open_external', { url: c.tokenUrl }); const v = d.querySelector('#mcp-tok').value; d.closest('.scrim') ? d.closest('.scrim').remove() : d.remove(); ok(b.dataset.tok === 'ok' ? v : ''); }); });
          if (!token) return;
        }
        const f = C.$(`[data-mcf="${t.dataset.id}"]`); if (f) f.innerHTML = `<span class="help" data-mcmsg="${t.dataset.id}">${x === 'mcp-login' ? 'Ouverture de la page de connexion…' : 'Vérification…'}</span>`;
        try { const r = await inv('mcp:connect', t.dataset.id, token); C.notice(r.message); } catch (err) { C.notice(err.message); }
        return page();
      }
      if (x === 'mcp-check') { await inv('ext:mcp-check', t.dataset.id); return page(); }
      if (x === 'api-key') { await inv('api:newKey'); C.S.settings = await inv('settings:get'); return page(); }
      if (x === 'api-copy') { await navigator.clipboard.writeText(get('api.key.value', '')); C.notice('Clé copiée.'); return; }
    } catch (err) { C.notice(err.message); return; }
  });
  // Cards in the Models list open the per-model page.
  document.addEventListener('click', (e) => { const c = e.target.closest('.set .card h4, .set .card .mico, .set .cfg'); if (!c) return; const card = c.closest('[data-mkey]'); if (card) { modelKey = card.dataset.mkey; page(); } });

  window.FabroSettings = { render, open: (t, label) => { tab = t; modelKey = null; goal = label || null; }, refresh: () => page(), tab: () => tab, index, nav: () => NAV.flatMap(([, l]) => l) };
})();
// Toggles outside a <label>: clicking the switch flips the checkbox before it.
document.addEventListener('click', (e) => {
  const tg = e.target.closest('.tg'); if (!tg || tg.closest('label')) return;
  const cb = tg.previousElementSibling; if (!cb || cb.type !== 'checkbox') return;
  cb.checked = !cb.checked; cb.dispatchEvent(new Event('change', { bubbles: true }));
});

if (window.fabro && fabro.on) fabro.on('searx', (d) => {
  const l = document.getElementById('sx-state'); if (!l) return;
  l.textContent = d.status === 'installing' ? `${d.step || ''} ${Math.round((d.progress || 0) * 100)} %` : d.status === 'running' ? 'En marche' : d.status === 'error' ? 'Erreur' : l.textContent;
});
// Strata progress lines while it installs or downloads.
if (window.fabro && fabro.on) fabro.on('engines', (d) => {
  const l = document.getElementById('strata-log'); if (!l || d.id !== 'strata') return;
  if (d.line) l.textContent = d.line.slice(0, 200);
  else if (d.step) l.textContent = d.step + (d.progress ? ` ${Math.round(d.progress * 100)} %` : '');
});
if (window.fabro && fabro.on) fabro.on('mcp:login', (d) => { const m = document.querySelector(`[data-mcmsg="${d.id}"]`); if (m) m.textContent = d.message; });
