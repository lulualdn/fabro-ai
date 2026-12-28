/* global window, structuredClone */
// Browser-only stand-in for boot.js + the core worker + Rust, so the real web/ui runs in plain Chromium
// (the engine behind WebView2 on Windows) in a second. Data is invented; nothing touches the disk.
(function () {
  const now = Date.now(), H = 36e5, listeners = new Map(), calls = [];
  const P = window.__PRESETS, opt = window.__FAKE || {};
  const answer = "Oui, mais pas entièrement sur la carte graphique.\n\n## Ce que ça donne sur ta RTX 3060\n\n| Modèle | Taille | Vitesse estimée |\n|---|---|---|\n| Fabro Chat 1.1 | 5 Go | 38 tok/s |\n| Fabro Lion 1 | 21 Go | 11 tok/s |\n\nLa partie qui ne tient pas dans les 12 Go de la carte passe dans la RAM. Comme c'est un modèle à experts, chaque mot ne lit qu'une petite partie des poids.\n\n```js\nconst place = taille * 1.15 <= vram ? 'carte' : 'carte + RAM';\n```\n\n- Ferme les jeux avant de le lancer.\n- Garde au moins 4 Go de RAM libres.\n";
  const convs = [
    ['c1', 'Faire tourner un modèle de 35B', 0.2, true], ['c2', 'Trajet de Pantin à Châtillon', 3], ['c3', 'Compte rendu de TP sur les capteurs', 20], ['c4', 'Idées pour le journal de ViaTransports', 27],
    ['c5', 'Script Lua pour la cabine MF77', 50], ['c6', 'Exercices sur les suites géométriques', 75], ['c7', 'Comparer Tauri et Electron', 98], ['c8', 'Affiche pour la fête du lycée', 150], ['c9', 'Budget du mois', 300],
    ...Array.from({ length: opt.many ? 60 : 6 }, (_, i) => ['m' + i, 'Ancienne conversation ' + (i + 1), 400 + i * 24]),
  ].map(([id, title, h, pinned]) => ({ id, title, updatedAt: now - h * H, pinned: !!pinned, agent: false, model: ['chat', 'chaton', 'guepard', 'lion'][id.charCodeAt(1) % 4] }));
  const body = (id) => ({ id, title: (convs.find((c) => c.id === id) || {}).title || 'Chat', model: 'chat', messages: Array.from({ length: opt.long ? 24 : 2 }, (_, i) => [
    { role: 'user', content: 'Est-ce que ma RTX 3060 peut faire tourner un modèle de 35 milliards de paramètres ?' }, { role: 'assistant', model: 'chat', tokS: 38, content: answer }]).flat() });
  const specs = Object.assign({ gpus: [{ name: 'NVIDIA GeForce RTX 3060', vendor: 'nvidia', vramGB: 12 }], accel: 'CUDA', gpuBudgetGB: 11, ramBudgetGB: 24, ramGB: 32, cores: 12, cpu: { name: 'AMD Ryzen 5 5600X', threads: 12, physical: 6, perf: 6, eff: 0 } }, opt.specs);
  const settings = Object.assign({ tune: { done: true }, motionLevel: 'normal' }, opt.settings);
  const models = P.models.map((p, i) => ({ ...p, installed: i < 2, localId: i < 2 ? p.key : null, fits: true, fitsGpu: i < 2, tokS: [120, 38, 41, 11][i], gpuGB: Math.min(p.sizeGB, 11), ramGB: Math.max(0, p.sizeGB - 11) }));
  const emit = (ev, d) => { for (const f of listeners.get(ev) || []) f(d); };
  const RPC = {
    'app:init': () => ({ settings, presets: P }), 'conv:list': () => structuredClone(convs), 'projects:list': () => [{ id: 'p1', name: 'Lycée', files: 3 }, { id: 'p2', name: 'ViaTransports', files: 1 }], specs: () => specs,
    'models:fabro': () => models, 'models:others': () => [], 'models:disk': () => 212, 'mem:list': () => ({ cats: ['Préférences'], items: [{ id: 1, text: 'Préfère les réponses courtes', cat: 'Préférences' }] }), 'tasks:list': () => [],
    'home:phrase': () => ({ text: 'Bonsoir {Lulu}.', sub: 'Fabro Chat · sur ton ordinateur' }), 'conv:get': (id) => { const c = body(id); c.pinned = (convs.find((x) => x.id === id) || {}).pinned; return c; },
    'conv:rename': (id, t) => { convs.find((c) => c.id === id).title = t; return true; }, 'conv:pin': (id, on) => { convs.find((c) => c.id === id).pinned = on; return true; },
    'conv:delete': (id) => { convs.splice(convs.findIndex((c) => c.id === id), 1); return true; },
    'conv:search': (q) => convs.filter((c) => /mod/i.test(q) && c.id === 'c7').map((c) => ({ id: c.id, title: c.title, snippet: 'la taille du [[modèle]] compte moins que la mémoire' })),
    'mods:active': () => ({ mods: [], themes: [] }), 'mods:list': () => ({ mods: [], themes: [], skills: [] }), 'connectors:list': () => [],
    'settings:get': () => settings, 'settings:set': (p) => { Object.assign(settings, p); return settings; },
    'chat:send': (o) => { const id = o.convId || 'n1'; if (!o.convId) convs.unshift({ id, title: o.text.slice(0, 48), updatedAt: Date.now(), pinned: false, model: 'chat' });
      const words = answer.split(/(?<= )/); let i = 0; setTimeout(function next() { emit('chat', { convId: id, tok: words.slice(i, i + 3).join('') }); i += 3; if (i < words.length) setTimeout(next, opt.pace || 12); else emit('chat', { convId: id, status: 'done', tokS: 38, final: answer }); }, 80);
      return { convId: id, title: o.text.slice(0, 48) }; },
  };
  const HOST = { 'acct.boot': () => ({ phase: 'open' }), 'acct.status': () => ({ current: { id: 'a', name: 'Lulu', hasPassword: false }, accounts: [{ id: 'a', name: 'Lulu', hasPassword: false }], max: 5 }) };
  const run = async (table, op, a) => { calls.push([op, ...a]); if (opt.log) console.log('call', op); if (table[op]) return table[op](...a); return /:list$/.test(op) ? [] : null; };
  const T = {
    core: { invoke: async (c, a) => { calls.push([c, a]); return c === 'boot_info' ? { version: '0.9.0', selftest: null } : null; }, convertFileSrc: (p, s) => `http://${s}.localhost/` },
    event: { listen: async () => () => {} }, window: { getCurrentWindow: () => ({ minimize() {}, toggleMaximize() {}, close() {}, startDragging() {} }) },
  };
  window.__TAURI__ = T; window.__calls = calls; window.__emit = emit;
  window.fabro = { tauri: T, paths: {}, start: async () => {}, host: (op, a) => run(HOST, op, [a]), invoke: (ch, ...a) => run(RPC, ch, a), on: (ev, f) => { (listeners.get(ev) || listeners.set(ev, []).get(ev)).push(f); return () => {}; } };
})();
