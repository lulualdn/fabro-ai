// Faux cœur pour la maquette : mêmes canaux que web/core/app.js, données inventées.
(function () {
  const H = 3600e3, now = Date.now();
  const P = { default: 'chat', models: [
    { key: 'chaton', name: 'Fabro Chaton 1', base: 'Gemma 3 1B', license: 'Gemma Terms of Use', sizeGB: 0.8, nativeCtx: 32768, ctx: 8192, temperature: 0.7, short: 'Ultra rapide · discussion et recherche', blurb: 'Ultra rapide. Discussion, recherche web et images.', agent: false },
    { key: 'chat', name: 'Fabro Chat 1.1', base: 'Gemma 4 E4B', license: 'Apache 2.0', sizeGB: 5.0, nativeCtx: 131072, ctx: 32768, temperature: 0.6, short: 'Par défaut · équilibré', blurb: 'L\'équilibre : rapide, comprend les images, fait les tâches courantes.', agent: true },
    { key: 'guepard', name: 'Fabro Guépard 1.1', base: 'gpt-oss-20b', license: 'Apache 2.0', sizeGB: 12.1, nativeCtx: 131072, ctx: 32768, temperature: 1.0, moe: true, reasoning: 'low', short: 'Raisonne avant de répondre', blurb: 'Raisonne avant de répondre. Bon en maths, code et outils.', agent: true },
    { key: 'lion', name: 'Fabro Lion 1', base: 'Qwen4-35B-A3B', license: 'Apache 2.0', sizeGB: 21.4, nativeCtx: 262144, ctx: 32768, temperature: 0.7, moe: true, short: 'Le plus fort · lourd', blurb: 'Le plus capable. Lourd : 21 Go, prévois de la RAM.', agent: true }] };
  let settings = { tune: { done: true }, homePhrase: true, chatbar: null };
  const tasks = [{ id: 't1', name: 'Revue de presse IA locale', mode: 'basic', every: 'day', at: '08:00', next: 'demain 08:00' }, { id: 't2', name: 'Résumé hebdo du projet Cahier Web', mode: 'ultra', every: 'week', days: 'lun', at: '09:00', next: 'lundi 09:00' }];
  const R = {
    'app:init': () => ({ settings, presets: P }),
    'settings:get': () => settings, 'settings:set': (p) => (settings = { ...settings, ...p }),
    'models:fabro': () => P.models.map((m, i) => ({ ...m, installed: i < 3, tokS: [140, 62, 38, 14][i] })),
    'models:others': () => [{ key: 'x:llama3', name: 'Llama 3.1 8B Instruct', source: 'Ollama', sizeGB: 4.9 }, { key: 'x:qwen', name: 'Qwen3 14B', source: 'LM Studio', sizeGB: 9.0 }],
    'conv:list': () => [{ id: 'c1', title: 'Plan du site Cahier Web', updatedAt: now - 0.4 * H, running: true }, { id: 'c2', title: 'Comparer RTX 3060 et 4060 pour l\'IA', updatedAt: now - 5 * H }, { id: 'c3', title: 'Résumé : rapport ADEME 2026', updatedAt: now - 26 * H }, { id: 'c4', title: 'Script OBS pour la régie', updatedAt: now - 70 * H }],
    'projects:list': () => [{ id: 'p1', name: 'Cahier Web' }],
    'specs': () => ({ accel: 'CUDA', gpus: [{ name: 'RTX 3060' }], gpuBudgetGB: 11, ramBudgetGB: 26, cores: 12 }),
    'home:phrase': () => ({ text: 'Prêt à reprendre {Cahier Web}, Lulu ?', sub: '6 chats cette semaine sur ce projet.', project: 'p1' }),
    'mem:list': () => ({ cats: { profil: 'Profil', preferences: 'Préférences', projets: 'Projets', personnes: 'Personnes', connaissances: 'Connaissances' }, items: Array.from({ length: 23 }, (_, i) => ({ id: i, cat: 'profil', text: 'x', date: now })) }),
    'tasks:list': () => tasks,
    'skills:list': () => [{ id: 's1', name: 'Rapport sourcé', desc: 'Structure un rapport avec sources et résumé.', source: 'Fabro', icon: 'book' }, { id: 's2', name: 'Présentation PowerPoint', desc: 'Crée un .pptx propre à partir d\'un plan.', source: 'importé', icon: 'slides' }, { id: 's3', name: 'Correction de copies', desc: 'Barème, annotations, note finale.', source: 'importé', icon: 'edit', enabled: false }],
    'mods:list': () => [{ id: 'm1', name: 'Minuteur Pomodoro', desc: 'Un minuteur dans la barre du haut.', source: 'importé', icon: 'calendar' }, { id: 'm2', name: 'Effets Halloween', desc: 'Citrouilles et chauves-souris en octobre.', source: 'Fabro', icon: 'sparkle', enabled: false }],
    'themes:list': () => [{ id: 'nord', name: 'Nord', colors: ['#eceff4', '#d8dee9', '#5e81ac'] }],
    'mcp:list': () => [{ id: 'fs', name: 'Fichiers (Documents)', tools: 11, type: 'stdio', status: 'ok' }, { id: 'gh', name: 'GitHub', tools: 26, type: 'http', status: 'error', enabled: false }],
    'api:status': () => ({ running: true, port: 11435, requests: 128 }),
  };
  window.fabro = {
    invoke: async (ch, ...a) => { if (R[ch]) return R[ch](...a); throw new Error('No handler for ' + ch); },
    host: async (op) => (op === 'acct.status' ? { open: true, current: { id: 'a', name: 'Lulu', hasPassword: true }, accounts: [{ id: 'a', name: 'Lulu' }] } : {}),
    on: () => () => {}, tauri: null,
  };
})();
