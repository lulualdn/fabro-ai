// Fabro 0.3: what the new UI calls. Models (the 4 Fabro presets + untested ones), chats, settings, home phrase.
// Runs in the core worker. Agent modes (Update 2) plug in at `runTurn` through `modes`.
const path = require('path');
const res = require('./res');
const store = require('./store');
const db = require('./store/db');
const engine = require('./engine');
const models = require('./models');
const system = require('./system');
const phrase = require('./phrase');
const echo = require('./agent/echo');
const mem = require('./mem');
const freeze = require('./freeze');
const warm = require('./warm');
const llm = require('./agent/llm');
const design = require('./design');
const webtools = require('./agent/web');
require('./firstrun');

const PRESETS = JSON.parse(res.text(__dirname, '../presets/fabro-models.json'));
const byKey = (k) => PRESETS.models.find((m) => m.key === k);
const running = new Map(); // convId -> AbortController
const doneHooks = new Map(); // convId -> [fn] (tasks: notify when finished)
const onDone = (id, f) => { if (!running.has(id)) return f(); (doneHooks.get(id) || doneHooks.set(id, []).get(id)).push(f); };
const H = (ch, fn) => self.ipc.handle(ch, (_e, ...a) => fn(...a));

let inited = false;
async function init() {
  if (inited) return; inited = true;
  store.init(); db.init();
  try { const r = require('./migrate-artifacts').convertOnce(); if (r.done || r.failed) console.log('kit', r); } catch (e) { console.warn('kit', e.message); }
  models.init((d) => { self.ui('dl', d); if (d.status === 'done' && d.model && !d.linked) require('./speed').onDownloaded(d.model); });
  require('./speed').init();
  await engine.init((s) => self.ui('engine', s));
}

// ── Models ──────────────────────────────────────────────────────────────────
async function localFor(preset) {
  if (preset.ext) return { ext: preset.ext };
  const l = await models.listLocal();
  if (preset.localId) return l.find((m) => m.id === preset.localId) || null;
  return l.find((m) => m.repo === preset.repo) || null;
}
// Models that are not part of the Fabro range: found in Ollama / LM Studio, imported or downloaded by hand.
// They run with a generic preset (chat only, no tools) and are shown as « Non testés ».
const SRC = { ollama: 'Ollama', lmstudio: 'LM Studio', folder: 'Dossier', hf: 'Hugging Face' };
async function otherModels() {
  const repos = new Set(PRESETS.models.map((p) => p.repo));
  const ext = await require('./engines-ext').models().catch(() => []);
  const viaOllama = ext.some((m) => m.ext.engine === 'ollama');
  return [...ext, ...(await models.listLocal()).filter((m) => !repos.has(m.repo) && m.role !== 'mmproj' && m.role !== 'embed' && !(viaOllama && m.source === 'ollama'))
    .map((m) => ({ key: 'x:' + m.id, localId: m.id, name: m.name || m.file, source: SRC[m.source] || (m.imported ? 'Dossier' : 'Hugging Face'),
      sizeGB: +((m.sizeBytes || 0) / 1e9).toFixed(1), nativeCtx: m.ctxTrain || 8192, moe: !!m.moe, untested: true }))];
}
// Réglages › Modèles › Régler : values chosen by the user for one model, on top of its preset.
function withCfg(p, settings = store.getSettings()) {
  const c = (settings.modelCfg || {})[p.key]; if (!c) return p;
  const n = (v) => (v === '' || v === null || v === undefined ? undefined : +v);
  const q = { ...p };
  if (n(c.temp) !== undefined) q.temperature = n(c.temp);
  if (c.reasoning) q.reasoning = c.reasoning;
  if (c.system) q.userSystem = String(c.system);
  if (n(c.maxTokens)) q.maxTokens = n(c.maxTokens);
  q.sampling = { top_p: n(c.topP), top_k: n(c.topK), min_p: n(c.minP), repeat_penalty: n(c.repeat), seed: n(c.seed) };
  const eng = {};
  if (n(c.gpuLayers) !== undefined) eng.gpuLayers = n(c.gpuLayers);
  if (n(c.threads)) eng.userThreads = n(c.threads);
  if (n(c.batch)) eng.batch = n(c.batch);
  if (n(c.ubatch)) eng.ubatch = n(c.ubatch);
  if (c.kv && c.kv !== 'auto') eng.kvType = c.kv;
  if (c.flash === false) eng.flashAttn = 'off';
  if (c.moeCpu && c.moeCpu !== 'auto') eng.cpuMoe = c.moeCpu === 'all' ? 'on' : 'off';
  if (c.mlock) eng.mlock = true;
  if (c.args) eng.extraArgs = c.args;
  if (c.engine === 'ik') eng.engine = 'ik';
  if (c.draft) eng.draft = String(c.draft);
  q.engineOpts = eng;
  // Lion can run on Strata (bêta): same GGUF, Strata spreads it over the card, the RAM and the SSD.
  if (p.strata && c.engine === 'strata') q.ext = { engine: 'strata', pick: { fabro: 'lion' } };
  return q;
}
async function presetOf(key) {
  if (/^[xos]:/.test(String(key))) {
    const o = (await otherModels()).find((m) => m.key === key);
    if (o) return { ...o, temperature: 0.7, ctx: Math.min(8192, o.nativeCtx), size: o.sizeGB < 3 ? 'tiny' : o.sizeGB < 8 ? 'small' : 'large',
      tools: ['web_search'], agent: false, based: o.name, license: 'Inconnue' };
  }
  return byKey(key) || byKey(PRESETS.default);
}
// Looks once per start for GGUF files of Ollama / LM Studio and lists them (files stay where they are).
let scanned = null;
function scanOthers(force) {
  if (!scanned || force) scanned = (async () => {
    try { const found = await models.scanImports(); const fresh = found.filter((c) => !c.already); if (fresh.length) await models.importModels(fresh); return fresh.length; }
    catch (e) { console.warn('scan', e.message); return 0; }
  })();
  return scanned;
}
async function fabroModels() {
  const specs = await system.getSpecs();
  const local = await models.listLocal();
  const mem = (specs.gpuBudgetGB || 0) + (specs.ramBudgetGB || 0);
  return PRESETS.models.map((p) => {
    const have = local.find((m) => m.repo === p.repo);
    const load = p.sizeGB - (p.tableGB || 0); // what really goes to memory: the table stays on the disk
    const fitsGpu = load * 1.15 <= (specs.gpuBudgetGB || 0);
    // Rough speed: memory bandwidth bound. GPU ~ 380 GB/s (3060), RAM ~ 40 GB/s; MoE reads ~1/7 of the weights.
    const read = p.moe ? load / 7 : load;
    const gpuPart = Math.min(1, (specs.gpuBudgetGB || 0) / (load * 1.15));
    const bw = specs.accel === 'cpu' ? 40 : 1 / (gpuPart / 380 + (1 - gpuPart) / 40);
    return { ...p, installed: !!have, localId: have ? have.id : null, library: have ? have.library || 'default' : null, fitsGpu, fits: load * 1.1 <= mem,
      tokS: Math.max(1, Math.round(bw / read * 0.55)), gpuGB: +Math.min(load, specs.gpuBudgetGB || 0).toFixed(1),
      ramGB: +Math.max(0, load - (specs.gpuBudgetGB || 0)).toFixed(1) };
  });
}
async function install(key, library) {
  const p = byKey(key); if (!p) throw new Error('Modèle inconnu');
  const r = await models.repoFiles(p.repo);
  const f = r.files.find((x) => x.quant === p.quant) || r.files.find((x) => x.file === r.preferred);
  return models.download({ repo: p.repo, file: f.file, catalogId: 'fabro-' + p.key, library });
}
async function freeDisk() {
  try { const s = require('fs').statfsSync(path.join(require('./paths').sharedDir())); return Math.round(s.bavail * s.bsize / 1e9); } catch { return null; }
}

// ── Chats ───────────────────────────────────────────────────────────────────
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const titleOf = (t) => { const s = String(t).replace(/\s+/g, ' ').trim(); return s.length > 48 ? s.slice(0, 46) + '…' : s; };

// Chaton has no agentic tools: anything that asks to act on files or the computer is refused (not silently tried).
const ACTION = /\b(cr[ée]e|g[ée]n[èe]re|fais|enregistre|sauvegarde|ouvre|lance|ex[ée]cute|supprime|renomme|d[ée]place|installe)[- ]?(moi|nous)?\b[^.?!]{0,40}\b(fichier|tableur|excel|word|docx|pdf|pptx|présentation|dossier|document|script|programme|application|app)\b/i;
function refusalFor(preset, text) {
  if (preset.key !== 'chaton') return null;
  if (ACTION.test(text)) return { message: 'Chaton ne crée pas de fichiers.', suggest: 'chat' };
  return null;
}

const WANTS_ART = /\b(document|rapport|fiche|pr[ée]sentation|diapo|slides?|tableau|tableur|page|app(li(cation)?)?|site|quiz|cv|lettre)\b/i;
function systemPrompt(preset, settings) {
  const name = (settings.profile && settings.profile.name) || '';
  const short = preset.size === 'tiny';
  return [
    `Tu es ${preset.name}, l'assistant de Fabro. Tu tournes en local sur l'ordinateur de l'utilisateur.`,
    name ? `L'utilisateur s'appelle ${name}.` : '',
    'Réponds dans la langue de l\'utilisateur. Va droit au but. Utilise le Markdown quand ça aide.',
    short ? 'Fais des réponses courtes. Si tu ne sais pas, dis-le.' : 'Structure les réponses longues avec des titres courts.',
    preset.key !== 'chaton' && settings.artifacts !== false ? '\n' + require('./cahier').PROMPT : '',
  ].filter(Boolean).join('\n');
}

// Attached files (text already extracted by the UI) travel in front of the user's words, in every later turn too.
const withFiles = (m) => (m.files && m.files.length ? m.files.map((f) => `<fichier nom="${String(f.name).replace(/"/g, '')}">\n${f.text}\n</fichier>`).join('\n\n') + '\n\n' : '') + m.content;
async function send({ convId, text, model = PRESETS.default, mode = 'chat', ephemeral = false, project = null, title = null, taskId = null, files = [] }) {
  warm.stop();
  await init();
  await scanOthers();
  const settings = store.getSettings();
  const preset = withCfg(await presetOf(model), settings);
  let conv = convId ? (ephemeral ? null : (() => { try { return db.getConversation(convId); } catch { return null; } })()) : null;
  files = (files || []).filter((f) => f && f.text).slice(0, 8);
  if (!text.trim() && files.length) text = files.length > 1 ? 'Lis ces fichiers et résume-les.' : 'Lis ce fichier et résume-le.';
  if (!conv) conv = { id: convId || uid(), title: title || (files.length && text.length < 40 ? files[0].name : titleOf(text)), taskId, created: Date.now(), messages: [], model: preset.key, project, ephemeral };
  // Refused or not installed: nothing is saved, the UI puts the text back in the chat bar.
  const refusal = refusalFor(preset, text);
  if (refusal) return { convId: conv.id, refusal, kept: false };
  if (mode !== 'chat' && preset.key === 'chaton') return { convId: conv.id, refusal: { message: 'Chaton ne fait pas le mode Agent.', suggest: 'chat' }, kept: false };
  if (mode !== 'chat' && preset.untested && !settings.agentAnyModel) return { convId: conv.id, refusal: { message: 'Le mode Agent marche seulement avec les modèles Fabro.', suggest: 'chat' }, kept: false };
  const local = await localFor(preset);
  if (!local && preset.untested) return { convId: conv.id, refusal: { message: 'Ce modèle n\'est plus sur ton ordinateur.' }, kept: false };
  if (!local) return { convId: conv.id, needsInstall: preset.key, kept: false };
  // Files: at most half of the context window, shared between them.
  const ctx = (settings.ctxByModel || {})[preset.key] || preset.ctx || 8192;
  const room = Math.floor(ctx * 3.2 * 0.5 / Math.max(1, files.length));
  const um = { role: 'user', content: text, at: Date.now() };
  if (files.length) um.files = files.map((f) => ({ name: String(f.name).slice(0, 120), kind: f.kind || '', text: String(f.text).slice(0, room), cut: String(f.text).length > room }));
  conv.messages.push(um);
  const reply = { role: 'assistant', content: '', model: preset.key, mode, at: Date.now() };
  conv.messages.push(reply);
  generate(conv, reply, { preset, local, settings, mode, ephemeral, text: withFiles(um) });
  return { convId: conv.id, title: conv.title };
}

// Chat mode: one web search when the question obviously needs fresh facts (no extra model call to decide).
// What never changes in a conversation, then the messages exactly as the engine already read them.
function coreOf(conv, preset, settings) {
  const pb = conv.project ? require('./projects').promptBlock(conv.project) : '';
  return systemPrompt(preset, settings) + (preset.userSystem ? '\n\n' + preset.userSystem : '') + (pb ? '\n\n' + pb : '');
}
const asSent = (m) => freeze.withNote({ role: m.role, content: withFiles(m) }, m.sentNote);
function historyOf(conv, n = conv.messages.length) {
  const past = conv.messages.slice(0, n).map(asSent);
  return conv.summary && conv.summary.upTo > 0 ? [{ role: 'user', content: '(Résumé de la conversation plus haut)\n' + conv.summary.text }, { role: 'assistant', content: 'Compris.' }, ...past.slice(conv.summary.upTo)] : past;
}

// The user starts typing: load the model and read what is already known, so that only their words are left to read.
let readying = null;
async function ready({ convId = null, model = PRESETS.default, project = null } = {}) {
  await init(); const settings = store.getSettings();
  if (settings.readAhead === false || running.size || readying || require('./governor').energyMode((settings.engine || {}).energy) === 'eco') return false;
  const preset = withCfg(await presetOf(model), settings), local = await localFor(preset); if (!local || local.ext || (preset.key === 'chaton' && !local)) return false;
  readying = (async () => {
    const conv = (convId && db.getConversation(convId)) || { id: convId || '', messages: [], project };
    const inst = await engine.ensure(local, { ctx: (settings.ctxByModel || {})[preset.key] || preset.ctx, ...(preset.engineOpts || {}) });
    if (running.size) return false; // the message is already gone
    const core = coreOf(conv, preset, settings), text = conv.id ? freeze.system(conv.id, `${preset.key}|${conv.mode || 'chat'}`, [{ id: 'core', text: core }], core).text : core;
    engine.acquire(inst); try { return await warm.ahead(inst, [{ role: 'system', content: text }, ...historyOf(conv)], { reasoning: preset.reasoning }); } finally { engine.release(inst); }
  })().catch(() => false).finally(() => { readying = null; });
  return readying;
}
const NEEDS_WEB = /\b(aujourd'hui|actualit[ée]s?|derni[eè]res? nouvelles|en ce moment|cette semaine|r[ée]cent|prix|cours de|m[ée]t[ée]o|score|r[ée]sultats? d[eu]|qui a gagn[ée]|sortie de|quand sort|cherche|recherche sur (le )?(web|internet)|sur internet|202[4-9])\b/i;

function generate(conv, reply, { preset, local, settings, mode, ephemeral, text, state }) {
  const ac = new AbortController(); running.set(conv.id, ac);
  const emit = (d) => self.ui('chat', { convId: conv.id, ...d });
  const ask = (conv.messages[conv.messages.length - 2] || {}).content || text; // the user's words, without attached files
  let lastSave = 0;
  const persist = (force) => { if (ephemeral) return; const t = Date.now(); if (force || t - lastSave > 1500) { lastSave = t; try { db.saveConversation(conv); } catch {} } };
  (async () => {
    let inst;
    const ctx = (settings.ctxByModel || {})[preset.key] || preset.ctx;
    const dbg = { model: preset.name, mode, ctx, at: Date.now() };
    try {
      emit({ status: 'loading' });
      if (local.ext) inst = { port: await require('./engines-ext').endpoint(local.ext), ext: true };
      else { inst = await engine.ensure(local, { ctx, ...(preset.engineOpts || {}) }); engine.acquire(inst); }
      emit({ status: 'thinking' });
      if (mode === 'basic' || mode === 'ultra') {
        const pbA = conv.project ? require('./projects').promptBlock(conv.project) : '';
        const memo = [pbA, !ephemeral && settings.memory !== false ? mem.promptBlock(ask, 2000) : ''].filter(Boolean).join('\n\n');
        const dza = settings.artifacts !== false && WANTS_ART.test(text) ? design.promptFor(text) : null;
        const hz = require('./harness'); const cn = require('./connectors'); const bw = require('./browser'); const mtools = [...bw.tools(), ...cn.tools(), ...await hz.mcpTools().catch(() => [])];
        const st = await echo.run({ port: inst.port, preset, mode, request: text, memory: memo, tools: mtools, callTool: (n, a) => (bw.has(n) ? bw.call(n, a) : cn.has(n) ? cn.call(n, a) : hz.mcpCall(n, a)), writerExtra: settings.artifacts !== false && WANTS_ART.test(text) ? require('./cahier').PROMPT + (dza ? '\n\n' + dza.text : '') : '', history: conv.messages.slice(0, -2), state, signal: ac.signal, ctxTokens: ctx,
          emit: (d) => {
            if (d.agent) { reply.agent = d.agent; emit({ agent: d.agent }); persist(); }
            if (d.tool) emit({ tool: d.tool });
            if (d.tok) { reply.content += d.tok; emit({ tok: d.tok }); }
          } });
        reply.content = st.answer || reply.content;
        reply.tokS = st.tokS || null;
        if (/<artefact\b/i.test(reply.content) && settings.designReview !== false) { const p = await design.polish(reply.content, { port: inst.port, signal: ac.signal, emit, direction: dza && dza.direction, ask: text, complete: llm.complete }); reply.content = p.content; if (p.issues.length) dbg.review = { issues: p.issues, left: p.left }; }
        dbg.calls = st.debug;
        if (!ephemeral && settings.memory !== false) { try { const n = await mem.learn(inst.port, conv.messages[conv.messages.length - 2].content, ac.signal); if (n) emit({ learned: n }); } catch {} }
        emit({ status: 'done', tokS: reply.tokS, final: reply.content });
        if (mode === 'ultra') self.ui('notify', { title: 'Fabro a fini', body: conv.title, convId: conv.id });
      } else {
        // Cache-stable prompt (freeze.js): the core stays the same for the whole chat; what depends on this
        // message (skills, memory, search results) travels in a note in front of the latest user message.
        const core = coreOf(conv, preset, settings);
        // What this message needs, unless an earlier note of the conversation already says it word for word.
        const said = conv.messages.slice((conv.summary && conv.summary.upTo) || 0, -2).map((m) => m.sentNote || '').join('\n');
        let sys = ''; const add = (t) => { if (!said.includes(t)) sys += '\n\n' + t; };
        { const sk = require('./harness').skillsFor(ask); if (sk) { add(sk.text); dbg.skills = sk.names; } }
        if (!ephemeral && settings.memory !== false) { const mb = mem.promptBlock(ask, preset.size === 'tiny' ? 400 : 1200); if (mb) add(mb); }
        const dz = preset.key !== 'chaton' && settings.artifacts !== false ? design.promptFor(ask) : null;
        if (dz) { add(dz.text); dbg.design = dz.direction.id; }
        if (NEEDS_WEB.test(ask) && (preset.tools === '*' || (preset.tools || []).includes('web_search'))) {
          emit({ status: 'searching' });
          try {
            const r = await webtools.search(ask.slice(0, 200), { count: 6 });
            reply.sources = r.results.slice(0, 6).map((x) => ({ title: x.title, url: x.url }));
            sys += `\n\nRésultats d'une recherche web (${new Date().toLocaleDateString('fr-FR')}). Appuie-toi dessus et cite-les avec [n] :\n` + r.results.slice(0, 6).map((x, i) => `[${i + 1}] ${x.title} — ${x.url}\n${x.snippet}`).join('\n');
            dbg.search = { query: ask.slice(0, 200), engine: r.engine, n: r.results.length };
          } catch (e) { dbg.search = { error: e.message }; }
          emit({ status: 'thinking' });
        }
        let past = historyOf(conv, conv.messages.length - 1);
        // Rolling summary: past 70 % of the context, the oldest messages are replaced by a summary (kept in conv.summary).
        const est = (l) => Math.round((core.length + sys.length + l.reduce((n, m) => n + m.content.length, 0)) / 3.2);
        if (est(past) > ctx * 0.7 && conv.messages.length > 6) {
          emit({ status: 'summarizing' });
          const cut = conv.messages.length - 5;
          const old = conv.messages.slice(0, cut).map((m) => `${m.role === 'user' ? 'Utilisateur' : 'Fabro'} : ${m.content}`).join('\n\n').slice(-ctx * 2);
          const r = await llm.complete(inst.port, { signal: ac.signal, temperature: 0.2, maxTokens: 700, messages: [
            { role: 'system', content: 'Résume cette conversation en gardant les faits, décisions, chiffres et demandes en cours. 15 lignes au plus.' },
            { role: 'user', content: (conv.summary ? 'Résumé précédent :\n' + conv.summary.text + '\n\nSuite :\n' : '') + old }] });
          conv.summary = { upTo: cut, text: r.text.trim(), at: Date.now() };
          past = [{ role: 'user', content: '(Résumé de la conversation plus haut)\n' + conv.summary.text }, { role: 'assistant', content: 'Compris.' }, ...conv.messages.slice(cut, -1).map(asSent)];
          dbg.summary = conv.summary.text;
          emit({ status: 'thinking' });
        }
        const fz = freeze.system(conv.id, `${preset.key}|${conv.mode || 'chat'}`, [{ id: 'core', text: core }], core);
        const late = [fz.late, sys.trim()].filter(Boolean).join('\n\n');
        if (late && past.length && past[past.length - 1].role === 'user') { past[past.length - 1] = freeze.withNote(past[past.length - 1], late); conv.messages[conv.messages.length - 2].sentNote = late; } // stays in place on the next turns: nothing before it is read twice
        else if (late) fz.text += '\n\n' + late;
        const msgs = [{ role: 'system', content: fz.text }, ...past];
        dbg.prompt = fz.text + (late ? '\n\n--- note avant le dernier message ---\n' + late : '');
        if (!inst.ext) dbg.start = await warm.begin(inst, fz.text, { reasoning: preset.reasoning, signal: ac.signal });
        const r = await llm.complete(inst.port, { messages: msgs, temperature: preset.temperature, reasoning: preset.reasoning, signal: ac.signal, maxTokens: preset.maxTokens, sampling: preset.sampling,
          onThink: (t) => emit({ thinking: t }), onTok: (t) => { reply.content += t; emit({ tok: t }); } });
        if (reply.sources && /\[\d\]/.test(reply.content)) { const add = '\n\n**Sources**\n' + reply.sources.map((x, i) => `${i + 1}. [${x.title}](${x.url})`).join('\n'); reply.content += add; emit({ tok: add }); }
        reply.tokS = r.tokS; dbg.promptTokens = r.promptTokens; dbg.tokens = r.tokens;
        if (/<artefact\b/i.test(reply.content) && settings.designReview !== false) { const p = await design.polish(reply.content, { port: inst.port, signal: ac.signal, emit, direction: dz && dz.direction, ask, complete: llm.complete, maxTokens: Math.max(3000, preset.maxTokens || 0) }); reply.content = p.content; if (p.issues.length) dbg.review = { issues: p.issues, left: p.left }; }
        emit({ status: 'done', tokS: reply.tokS });
        // Learned rule: proposed under the reply, kept only on a click.
        if (preset.key !== 'chaton') { const rule = await require('./rules').propose(inst.port, conv, ac.signal).catch(() => null); if (rule) { reply.rule = { text: rule }; emit({ rule: reply.rule }); } }
      }
    } catch (e) {
      if (e.name === 'AbortError') { reply.stopped = true; if (reply.agent) reply.agent.interrupted = true; emit({ status: 'done', stopped: true }); }
      else { reply.error = e.message; if (reply.agent) reply.agent.interrupted = true; emit({ status: 'error', error: e.message, code: e.code }); }
    } finally {
      // MyCahier artifacts: <artefact …> blocks become saved pages; the reply keeps a card marker.
      if (!reply.error && !ephemeral && /<artefact\b/i.test(reply.content || '')) {
        try { const r = require('./cahier').save(reply.content, { conv, db, uid }); reply.content = r.text; reply.artifacts = r.ids; emit({ content: r.text, artifacts: r.ids }); } catch (e) { console.warn('cahier', e.message); }
      }
      dbg.tokS = reply.tokS; dbg.secs = Math.round((Date.now() - dbg.at) / 1000); reply.debug = dbg;
      emit({ debug: dbg });
      running.delete(conv.id);
      persist(true);
      for (const f of doneHooks.get(conv.id) || []) try { f(reply); } catch {}
      doneHooks.delete(conv.id);
      if (inst && conv.project && !reply.error && !reply.stopped) await require('./projects').afterChat(conv, inst.port).catch(() => {});
      if (inst && !inst.ext) engine.release(inst);
    }
  })();
}

// Resume an Agent run that stopped (pause, crash, app closed) from its last checkpoint.
async function resume(convId) {
  await init();
  const conv = db.getConversation(convId); if (!conv) throw new Error('Conversation introuvable');
  const reply = conv.messages[conv.messages.length - 1];
  if (!reply || !reply.agent || reply.agent.phase === 'done' || running.has(convId)) return { ok: false };
  const preset = withCfg(await presetOf(reply.model));
  const local = await localFor(preset); if (!local) return { ok: false, needsInstall: preset.key };
  const st = reply.agent; delete st.interrupted; st.started = Date.now() - 1000; reply.content = ''; delete reply.error; delete reply.stopped;
  generate(conv, reply, { preset, local, settings: store.getSettings(), mode: reply.mode || st.mode, ephemeral: false, text: st.request, state: st });
  return { ok: true };
}


// ── Handlers ────────────────────────────────────────────────────────────────
H('searx:status', () => require('./searx').status());
H('searx:ensure', () => require('./searx').ensure({ force: true }));
H('searx:restart', () => require('./searx').restart());
// SearXNG starts (and installs the first time) in the background, after the app is up.
setTimeout(() => require('./searx').ensure().catch(() => {}), 15000);
H('rules:answer', async (convId, i, keep) => {
  const conv = db.getConversation(convId); const m = conv && conv.messages[i];
  if (!m || !m.rule) return false;
  if (keep) mem.add(m.rule.text, 'preferences', 'deduit'); else require('./rules').refuse(m.rule.text);
  m.rule.answered = keep ? 'kept' : 'refused'; db.saveConversation(conv); return true;
});
H('engines:status', () => require('./engines-ext').status());
H('engines:set', async (id, on) => { const e = store.getSettings().engines || {}; store.setSettings({ engines: { ...e, [id]: !!on } }); if (on) { const b = require('./engines-ext').B[id]; if (b && !(await b.running()) && (await b.find())) await b.start().catch(() => {}); } return require('./engines-ext').status(); });
H('engines:install', async (id) => { if (id !== 'strata') throw new Error('Installe Ollama depuis ollama.com.'); await require('./engines-ext').B.strata.install(); return require('./engines-ext').status(); });
H('engines:strataPlan', (pick) => require('./engines-ext').B.strata.plan(pick));
H('engines:strataLaunch', async (pick) => { const e = store.getSettings().engines || {}; store.setSettings({ engines: { ...e, strata: true, strataModel: pick } }); await require('./engines-ext').B.strata.launch(pick, (l) => self.ui('engines', { id: 'strata', line: l })); return require('./engines-ext').status(); });
H('engines:stop', async (id) => { const b = require('./engines-ext').B[id]; if (b.stop) await b.stop(); return require('./engines-ext').status(); });
H('engines:start', async (id) => { await require('./engines-ext').B[id].start(); return true; });
H('models:others', async (force) => { await init(); await scanOthers(force); return otherModels(); });
H('models:search', async (q) => { await init(); return (await models.searchRich(String(q || '').slice(0, 80), { limit: 12 })).filter((m) => !m.gated && !/asr|embed|rerank|guard|tts|whisper|mmproj|vision-encoder/i.test(m.repo)).map((m) => ({ repo: m.repo, downloads: m.downloads })); });
// Any GGUF repo from Hugging Face: the quant the catalog prefers for this computer.
H('models:installRepo', async (repo, library) => {
  await init();
  const r = await models.repoFiles(repo);
  const f = r.files.find((x) => x.file === r.preferred) || r.files[0];
  if (!f) throw new Error('Pas de fichier GGUF utilisable dans ce dépôt.');
  return models.download({ repo, file: f.file, library });
});
H('agent:resume', (id) => resume(id));
H('mem:list', async () => { await init(); return { cats: mem.CATS, items: mem.list() }; });
H('mem:add', async (t, c) => { await init(); return mem.add(t, c, 'dit'); });
H('mem:update', async (id, p) => { await init(); return mem.update(id, p); });
H('mem:delete', async (id) => { await init(); return mem.remove(id); });
H('conv:export', async (id, anon = true) => { await init(); return require('./export').save(id, { anon }); });
H('conv:truncate', async (id, i) => { await init(); const c = db.getConversation(id); if (c && i >= 0) { c.messages = c.messages.slice(0, i); db.saveConversation(c); } return true; });
H('conv:rate', async (id, i, v) => { await init(); const c = db.getConversation(id); if (c && c.messages[i]) { c.messages[i].rate = v; db.saveConversation(c); } return true; });
H('feedback:send', async (o) => { await init(); return require('./feedback').send(o); });
H('app:init', async () => { await init(); return { settings: store.getSettings(), presets: PRESETS }; });
H('models:fabro', async () => { await init(); return fabroModels(); });
H('models:install', async (key, library) => { await init(); return install(key, library); });
H('models:disk', freeDisk);
for (const [ch, fn] of [['get', 'get'], ['measure', 'measure'], ['add', 'addTo'], ['cancel', 'cancel']]) H('speed:' + ch, async (id) => { await init(); return require('./speed')[fn](id); });
// Emplacements : bibliothèques de modèles (un dossier choisi dans le sélecteur natif, déjà autorisé côté Rust),
// déplacement d'un modèle, environnements et dossiers contrôlés (places.rs).
const placesView = async () => { await init(); const [p, libs, local] = await Promise.all([self.host.call('places.get', {}), models.librariesView(), models.listLocal()]);
  return { ...p, libraries: libs, defaultLibrary: store.getSettings().defaultLibrary || 'default',
    models: local.filter((m) => !m.imported).map((m) => ({ id: m.id, name: m.name || m.id, library: m.library || 'default', size: m.sizeBytes || 0 })) }; };
H('places:get', placesView);
H('places:addLibrary', async (dir) => { await models.addLibrary(String(dir)); return placesView(); });
H('places:setDefaultLibrary', async (id) => { await models.setDefaultLibrary(id); return placesView(); });
H('places:removeLibrary', async (id) => { const l = (await models.librariesView()).find((x) => x.id === id); await models.removeLibrary(id);
  if (l) { const g = ((await self.host.call('places.get', {})).grants || []).find((x) => x.path === l.path); if (g && !g.controlled) await self.host.call('places.revoke', { path: l.path }); }
  return placesView(); });
H('places:move', async (id, lib) => { await init(); await models.move(id, lib, () => engine.stop(id)); return placesView(); });
H('places:op', async (op, a) => { if (!['setEnv', 'revoke', 'setGrant', 'resetOutput'].includes(op)) throw new Error('op'); await self.host.call('places.' + op, a || {}); return placesView(); });
H('models:catalog', async () => { await init(); return models.catalog(); });
H('chat:send', send);
H('chat:ready', ready);
H('chat:stop', (convId) => { const a = running.get(convId); if (a) a.abort(); return !!a; });
H('conv:list', async () => { await init(); return db.listConversations(); });
H('conv:get', async (id) => { await init(); const c = db.getConversation(id); if (c) c.running = running.has(id); return c; });
H('conv:delete', async (id) => { await init(); return db.deleteConversation(id); });
H('conv:rename', async (id, title) => { await init(); return db.patchConversation(id, { title }); });
H('conv:pin', async (id, on) => { await init(); return db.patchConversation(id, { pinned: !!on }); });
H('conv:search', async (q) => { await init(); return db.searchConversations(q); });
H('projects:list', async () => { await init(); return db.listProjects(); });
H('settings:get', async () => { await init(); return store.getSettings(); });
H('settings:set', async (p) => { await init(); return store.setSettings(p); });
H('home:phrase', async (name) => { await init(); return phrase.get({ name, convs: db.listConversations(), projects: db.listProjects(), presets: PRESETS, localFor, engine }); });
H('specs', () => system.getSpecs());

// Runs fn(port) with the default model loaded (project summary on demand…).
async function withEngine(fn) {
  const settings = store.getSettings();
  const preset = withCfg(await presetOf(settings.model || PRESETS.default), settings); const local = await localFor(preset);
  if (!local) throw new Error(`${preset.name} n'est pas installé.`);
  if (local.ext) return fn(await require('./engines-ext').endpoint(local.ext));
  const inst = await engine.ensure(local, { ctx: (settings.ctxByModel || {})[preset.key] || preset.ctx, ...(preset.engineOpts || {}) });
  engine.acquire(inst);
  try { return await fn(inst.port); } finally { engine.release(inst); }
}
require('./connectors').init(); require('./engines-alt').init();
require('./cloud').init();
require('./projects').init({ init, withEngine });
require('./harness').init({ send, presetOf, withCfg, localFor, PRESETS, onDone, otherModels: async () => { await scanOthers(); return otherModels(); } });
module.exports = { send, fabroModels, PRESETS };
