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
require('./firstrun');

const PRESETS = JSON.parse(res.text(__dirname, '../presets/fabro-models.json'));
const byKey = (k) => PRESETS.models.find((m) => m.key === k);
const running = new Map(); // convId -> AbortController
const H = (ch, fn) => self.ipc.handle(ch, (_e, ...a) => fn(...a));

let inited = false;
async function init() {
  if (inited) return; inited = true;
  store.init(); db.init();
  try { const r = require('./migrate-artifacts').convertOnce(); if (r.done || r.failed) console.log('kit', r); } catch (e) { console.warn('kit', e.message); }
  models.init((d) => self.ui('dl', d));
  await engine.init((s) => self.ui('engine', s));
}

// ── Models ──────────────────────────────────────────────────────────────────
async function localFor(preset) {
  const l = await models.listLocal();
  if (preset.localId) return l.find((m) => m.id === preset.localId) || null;
  return l.find((m) => m.repo === preset.repo) || null;
}
// Models that are not part of the Fabro range: found in Ollama / LM Studio, imported or downloaded by hand.
// They run with a generic preset (chat only, no tools) and are shown as « Non testés ».
const SRC = { ollama: 'Ollama', lmstudio: 'LM Studio', folder: 'Dossier', hf: 'Hugging Face' };
async function otherModels() {
  const repos = new Set(PRESETS.models.map((p) => p.repo));
  return (await models.listLocal()).filter((m) => !repos.has(m.repo) && m.role !== 'mmproj' && m.role !== 'embed')
    .map((m) => ({ key: 'x:' + m.id, localId: m.id, name: m.name || m.file, source: SRC[m.source] || (m.imported ? 'Dossier' : 'Hugging Face'),
      sizeGB: +((m.sizeBytes || 0) / 1e9).toFixed(1), nativeCtx: m.ctxTrain || 8192, moe: !!m.moe, untested: true }));
}
async function presetOf(key) {
  if (String(key).startsWith('x:')) {
    const o = (await otherModels()).find((m) => m.key === key);
    if (o) return { ...o, temp: 0.7, ctx: Math.min(8192, o.nativeCtx), size: o.sizeGB < 3 ? 'tiny' : o.sizeGB < 8 ? 'small' : 'large',
      tools: [], agent: false, based: o.name, license: 'Inconnue' };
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
    const fitsGpu = p.sizeGB * 1.15 <= (specs.gpuBudgetGB || 0);
    // Rough speed: memory bandwidth bound. GPU ~ 380 GB/s (3060), RAM ~ 40 GB/s; MoE reads ~1/7 of the weights.
    const read = p.moe ? p.sizeGB / 7 : p.sizeGB;
    const gpuPart = Math.min(1, (specs.gpuBudgetGB || 0) / (p.sizeGB * 1.15));
    const bw = specs.accel === 'cpu' ? 40 : 1 / (gpuPart / 380 + (1 - gpuPart) / 40);
    return { ...p, installed: !!have, localId: have ? have.id : null, fitsGpu, fits: p.sizeGB * 1.1 <= mem,
      tokS: Math.max(1, Math.round(bw / read * 0.55)), gpuGB: +Math.min(p.sizeGB, specs.gpuBudgetGB || 0).toFixed(1),
      ramGB: +Math.max(0, p.sizeGB - (specs.gpuBudgetGB || 0)).toFixed(1) };
  });
}
async function install(key) {
  const p = byKey(key); if (!p) throw new Error('Modèle inconnu');
  const r = await models.repoFiles(p.repo);
  const f = r.files.find((x) => x.quant === p.quant) || r.files.find((x) => x.file === r.preferred);
  return models.download({ repo: p.repo, file: f.file, catalogId: 'fabro-' + p.key });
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

function systemPrompt(preset, settings) {
  const name = (settings.profile && settings.profile.name) || '';
  const short = preset.size === 'tiny';
  return [
    `Tu es ${preset.name}, l'assistant de Fabro. Tu tournes en local sur l'ordinateur de l'utilisateur.`,
    name ? `L'utilisateur s'appelle ${name}.` : '',
    'Réponds dans la langue de l\'utilisateur. Va droit au but. Utilise le Markdown quand ça aide.',
    short ? 'Fais des réponses courtes. Si tu ne sais pas, dis-le.' : 'Structure les réponses longues avec des titres courts.',
  ].filter(Boolean).join('\n');
}

async function send({ convId, text, model = PRESETS.default, mode = 'chat', ephemeral = false, project = null }) {
  await init();
  await scanOthers();
  const preset = await presetOf(model);
  const settings = store.getSettings();
  let conv = convId ? (ephemeral ? null : (() => { try { return db.getConversation(convId); } catch { return null; } })()) : null;
  if (!conv) conv = { id: convId || uid(), title: titleOf(text), created: Date.now(), messages: [], model: preset.key, project, ephemeral };
  // Refused or not installed: nothing is saved, the UI puts the text back in the chat bar.
  const refusal = refusalFor(preset, text);
  if (refusal) return { convId: conv.id, refusal, kept: false };
  if (mode !== 'chat') return { convId: conv.id, refusal: { message: 'Les modes Agent arrivent bientôt.' }, kept: false };
  const local = await localFor(preset);
  if (!local && preset.untested) return { convId: conv.id, refusal: { message: 'Ce modèle n\'est plus sur ton ordinateur.' }, kept: false };
  if (!local) return { convId: conv.id, needsInstall: preset.key, kept: false };
  conv.messages.push({ role: 'user', content: text, at: Date.now() });
  const reply = { role: 'assistant', content: '', model: preset.key, at: Date.now() };
  conv.messages.push(reply);
  const ac = new AbortController(); running.set(conv.id, ac);
  const emit = (d) => self.ui('chat', { convId: conv.id, ...d });
  (async () => {
    let inst;
    try {
      emit({ status: 'loading' });
      inst = await engine.ensure(local, { ctx: (settings.ctxByModel || {})[preset.key] || preset.ctx });
      engine.acquire(inst);
      emit({ status: 'thinking' });
      const msgs = [{ role: 'system', content: systemPrompt(preset, settings) }, ...conv.messages.slice(0, -1).map((m) => ({ role: m.role, content: m.content }))];
      const body = { messages: msgs, stream: true, temperature: preset.temperature, stream_options: { include_usage: true } };
      if (preset.reasoning) body.reasoning_effort = preset.reasoning;
      const r = await fetch(`http://127.0.0.1:${inst.port}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ac.signal });
      if (!r.ok) throw new Error(`Le moteur a répondu ${r.status} : ${(await r.text()).slice(0, 300)}`);
      const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = '', t0 = 0, n = 0, usage = null;
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith('data:')) continue;
          const d = line.slice(5).trim(); if (d === '[DONE]') continue;
          let j; try { j = JSON.parse(d); } catch { continue; }
          if (j.usage) usage = j.usage;
          const delta = j.choices && j.choices[0] && j.choices[0].delta;
          if (!delta) continue;
          const tok = delta.content || '';
          if (delta.reasoning_content) emit({ thinking: delta.reasoning_content });
          if (tok) { if (!t0) t0 = performance.now(); n++; reply.content += tok; emit({ tok }); }
        }
      }
      const secs = t0 ? (performance.now() - t0) / 1000 : 0;
      reply.tokS = secs > 0.2 ? Math.round(((usage && usage.completion_tokens) || n) / secs) : null;
      emit({ status: 'done', tokS: reply.tokS });
    } catch (e) {
      if (e.name === 'AbortError') { reply.stopped = true; emit({ status: 'done', stopped: true }); }
      else { reply.error = e.message; emit({ status: 'error', error: e.message, code: e.code }); }
    } finally {
      if (inst) engine.release(inst);
      running.delete(conv.id);
      if (!ephemeral) db.saveConversation(conv);
    }
  })();
  return { convId: conv.id, title: conv.title };
}

// ── Handlers ────────────────────────────────────────────────────────────────
H('models:others', async (force) => { await init(); await scanOthers(force); return otherModels(); });
H('models:search', async (q) => { await init(); return (await models.searchRich(String(q || '').slice(0, 80), { limit: 12 })).filter((m) => !m.gated && !/asr|embed|rerank|guard|tts|whisper|mmproj|vision-encoder/i.test(m.repo)).map((m) => ({ repo: m.repo, downloads: m.downloads })); });
// Any GGUF repo from Hugging Face: the quant the catalog prefers for this computer.
H('models:installRepo', async (repo) => {
  await init();
  const r = await models.repoFiles(repo);
  const f = r.files.find((x) => x.file === r.preferred) || r.files[0];
  if (!f) throw new Error('Pas de fichier GGUF utilisable dans ce dépôt.');
  return models.download({ repo, file: f.file });
});
H('app:init', async () => { await init(); return { settings: store.getSettings(), presets: PRESETS }; });
H('models:fabro', async () => { await init(); return fabroModels(); });
H('models:install', async (key) => { await init(); return install(key); });
H('models:disk', freeDisk);
H('models:catalog', async () => { await init(); return models.catalog(); });
H('chat:send', send);
H('chat:stop', (convId) => { const a = running.get(convId); if (a) a.abort(); return !!a; });
H('conv:list', async () => { await init(); return db.listConversations(); });
H('conv:get', async (id) => { await init(); return db.getConversation(id); });
H('conv:delete', async (id) => { await init(); return db.deleteConversation(id); });
H('conv:rename', async (id, title) => { await init(); return db.patchConversation(id, { title }); });
H('conv:search', async (q) => { await init(); return db.searchConversations(q); });
H('projects:list', async () => { await init(); return db.listProjects(); });
H('settings:get', async () => { await init(); return store.getSettings(); });
H('settings:set', async (p) => { await init(); return store.setSettings(p); });
H('home:phrase', async (name) => { await init(); return phrase.get({ name, convs: db.listConversations(), projects: db.listProjects(), presets: PRESETS, localFor, engine }); });
H('specs', () => system.getSpecs());

module.exports = { send, fabroModels, PRESETS };
