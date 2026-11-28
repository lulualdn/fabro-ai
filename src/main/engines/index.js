'use strict';
// Fabro engines. No engine wins everywhere: per model, Fabro tries the engines this machine can run and keeps the
// fastest one that keeps the quality (src/main/engines/backends.js lists them, llama.cpp is the reference).
// - ensure(model): the winner for that model, or llama.cpp. If the winner fails, llama.cpp takes over at once
//   (automatic fallback); after two failures the winner is forgotten.
// - compete(model): the arena. llama.cpp and its variants first (arena.js: alone, n-gram, MTP, DFlash), then every
//   other installed engine that can run the model. Measures: time to first token, tokens per second, a long
//   prompt (~6 000 tokens) for prompt speed and recall. Quality: 5 checks with an exact answer, including two tool
//   calls. An engine that fails a check llama.cpp passes is eliminated.
// - After an engine update (other version string), the stored result is stale and the arena runs again.
const fs = require('fs');
const backends = require('./backends');
const proc = require('./proc');

let emit = () => {};
let mem = null;
const file = () => require('../paths').inShared('engines.json');
function db() { if (!mem) { try { mem = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { mem = {}; } mem.winners = mem.winners || {}; mem.fails = mem.fails || {}; } return mem; }
function save() { try { fs.writeFileSync(file(), JSON.stringify(db(), null, 1)); } catch {} }
const engine = () => require('../engine');

async function versions() {
  const out = {};
  try { const m = await engine().readMeta(); out.llamacpp = (m && (m.tag || m.build)) || ''; } catch { out.llamacpp = ''; }
  for (const b of backends.list()) if (b.id !== 'llamacpp' && b.installed() && b.version) { try { out[b.id] = String(await b.version()).slice(0, 80); } catch { out[b.id] = ''; } }
  return out;
}

async function status() {
  const specs = await require('../system').getSpecs().catch(() => ({}));
  const out = [];
  for (const b of backends.list()) {
    const av = await b.available(specs);
    out.push({ id: b.id, name: b.name, note: b.note, noteFr: b.noteFr || b.note, whyFr: av.whyFr || av.why || '', kind: b.kind, experimental: b.experimental, available: !!av.ok, why: av.why || '', installed: b.installed(),
      running: b.id === 'strata' ? await b.running() : undefined, settings: b.id === 'ik_llama' ? (backends.settings().ik_llama || {}) : undefined });
  }
  return { engines: out, winners: db().winners, live: proc.list() };
}

// ── run a model ──
async function ensure(m) {
  const w = db().winners[m.id];
  if (w && w.backend && w.backend !== 'llamacpp' && !(backends.settings().off || {})[w.backend]) {
    const b = backends.get(w.backend);
    if (b && b.installed() && b.supports(m)) {
      try { const r = await b.ensure(m); db().fails[m.id] = 0; return { ...r, backend: b.id }; }
      catch (e) {
        const n = (db().fails[m.id] || 0) + 1; db().fails[m.id] = n;
        if (n >= 2) delete db().winners[m.id];
        save();
        emit({ type: 'fallback', model: m.name, from: b.name, error: String(e.message || e).slice(0, 200) });
      }
    }
  }
  const inst = await engine().ensure(m);
  return { base: `http://127.0.0.1:${inst.port}/v1`, model: m.name, inst, backend: 'llamacpp' };
}

// ── the arena ──
const TOOL = [{ type: 'function', function: { name: 'get_weather', description: 'Current weather for a city', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } } },
  { type: 'function', function: { name: 'read_file', description: 'Read a text file', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } } }];
const CHECKS = [
  { id: 'math', body: { messages: [{ role: 'user', content: 'Combien font 17 + 25 ? Réponds seulement par le nombre.' }], max_tokens: 20 }, ok: (j) => /\b42\b/.test(text(j)) },
  { id: 'json', body: { messages: [{ role: 'user', content: 'Réponds uniquement avec un objet JSON de la forme {"ville": "...", "pays": "..."} pour la capitale de l’Italie. Rien d’autre.' }], max_tokens: 60 },
    ok: (j) => { try { const o = JSON.parse(text(j).replace(/^```(json)?|```$/g, '').trim()); return /rome/i.test(o.ville) && /ital/i.test(o.pays); } catch { return false; } } },
  { id: 'follow', body: { messages: [{ role: 'user', content: 'Écris exactement trois mots, en majuscules, séparés par des tirets, sur le thème de la mer.' }], max_tokens: 30 }, ok: (j) => /^[A-ZÀ-Ý]+-[A-ZÀ-Ý]+-[A-ZÀ-Ý]+\.?$/.test(text(j).trim()) },
  { id: 'tool_weather', body: { messages: [{ role: 'user', content: 'Quel temps fait-il à Lyon ? Utilise l’outil.' }], max_tokens: 120, tools: TOOL }, ok: (j) => toolIs(j, 'get_weather', (a) => /lyon/i.test(a.city || '')) },
  { id: 'tool_file', body: { messages: [{ role: 'user', content: 'Lis le fichier C:/notes/budget.txt et dis-moi ce qu’il contient.' }], max_tokens: 120, tools: TOOL }, ok: (j) => toolIs(j, 'read_file', (a) => /budget\.txt/i.test(a.path || '')) },
];
const PROMPTS = ['Explique en quatre phrases pourquoi le ciel est bleu.', 'Écris une fonction JavaScript qui inverse une chaîne, avec un commentaire.', 'Donne une liste de cinq idées de repas rapides.'];
const text = (j) => String(((((j || {}).choices || [])[0] || {}).message || {}).content || '');
function toolIs(j, name, test) { const c = ((((j || {}).choices || [])[0] || {}).message || {}).tool_calls || []; if (!c.length || c[0].function.name !== name) return false; try { return test(JSON.parse(c[0].function.arguments || '{}')); } catch { return false; } }
async function call(base, model, body, signal, timeoutMs = 180000) {
  const r = await fetch(base + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, temperature: 0, ...body }), signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
// tokens/s from a streamed answer (counts content deltas when the server gives no usage)
async function stream(base, model, prompt, signal) {
  const t0 = Date.now(); let first = 0, n = 0, usage = 0;
  const r = await fetch(base + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
    body: JSON.stringify({ model, temperature: 0, max_tokens: 200, stream: true, stream_options: { include_usage: true }, messages: [{ role: 'user', content: prompt }] }) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    buf += dec.decode(value, { stream: true }); let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!l.startsWith('data:') || l === 'data: [DONE]') continue;
      try { const j = JSON.parse(l.slice(5)); const d = ((j.choices || [])[0] || {}).delta || {}; if (d.content || d.reasoning_content) { if (!first) first = Date.now(); n++; } if (j.usage && j.usage.completion_tokens) usage = j.usage.completion_tokens; } catch {}
    }
  }
  const end = Date.now(); const toks = usage || n;
  return { ttftMs: first ? first - t0 : end - t0, tokPerSec: +(toks / Math.max(0.05, (end - (first || t0)) / 1000)).toFixed(1) };
}
async function longPrompt(base, model, signal) {
  const filler = Array.from({ length: 220 }, (_, i) => `Note ${i + 1} : le carnet de bord mentionne des vents faibles, une mer calme et un ciel dégagé ce jour-là.`).join('\n');
  const needle = 'Le code du coffre est 4817.';
  const content = `${filler.slice(0, filler.length / 2)}\n${needle}\n${filler.slice(filler.length / 2)}\n\nQuel est le code du coffre ? Réponds seulement par le nombre.`;
  const t0 = Date.now(); const j = await call(base, model, { messages: [{ role: 'user', content }], max_tokens: 12 }, signal, 600000);
  const sec = (Date.now() - t0) / 1000; const pt = (j.usage && j.usage.prompt_tokens) || Math.round(content.length / 3.5);
  return { promptTokPerSec: Math.round(pt / Math.max(0.05, sec)), recall: /4817/.test(text(j)) };
}
async function measure(base, model, signal, step) {
  await call(base, model, { messages: [{ role: 'user', content: 'Bonjour' }], max_tokens: 4 }, signal).catch(() => {}); // warm-up
  const speed = []; for (const p of PROMPTS) speed.push(await stream(base, model, p, signal));
  step && step({ phase: 'quality' });
  const checks = {}; for (const c of CHECKS) { try { checks[c.id] = c.ok(await call(base, model, c.body, signal)); } catch { checks[c.id] = false; } }
  let long = null; try { long = await longPrompt(base, model, signal); } catch { long = { promptTokPerSec: 0, recall: false }; }
  const avg = (k) => +(speed.reduce((a, r) => a + r[k], 0) / speed.length).toFixed(1);
  return { tokPerSec: avg('tokPerSec'), ttftMs: Math.round(avg('ttftMs')), promptTokPerSec: long.promptTokPerSec, checks: { ...checks, long_recall: long.recall } };
}

let running = null;
async function compete(m, { onStep } = {}) {
  if (running) return { busy: true };
  const ctrl = new AbortController(); running = { model: m.id, abort: () => ctrl.abort() };
  const step = (s) => { const e = { type: 'arena', model: m.name, ...s }; emit(e); if (onStep) try { onStep(e); } catch {} };
  const results = [];
  try {
    // 1. llama.cpp: pick its best variant (alone, n-gram, MTP, DFlash), then measure that variant like the others
    step({ engine: 'llamacpp', phase: 'start' });
    let variant = null;
    try { variant = await require('../arena').run(m, engine().benchApi, { onStep: (s) => step({ engine: 'llamacpp', ...s }) }); } catch (e) { step({ engine: 'llamacpp', phase: 'error', error: e.message }); }
    try {
      const inst = await engine().ensure(m); engine().acquire(inst);
      try { results.push({ engine: 'llamacpp', variant: variant && variant.winner, ...(await measure(`http://127.0.0.1:${inst.port}/v1`, m.name, ctrl.signal, (s) => step({ engine: 'llamacpp', ...s }))) }); }
      finally { engine().release(inst); }
      step({ engine: 'llamacpp', phase: 'done', ...results[results.length - 1] });
    } catch (e) { results.push({ engine: 'llamacpp', error: String(e.message || e).slice(0, 300) }); step({ engine: 'llamacpp', phase: 'error', error: e.message }); }
    // 2. the other engines
    const specs = await require('../system').getSpecs().catch(() => ({}));
    for (const b of backends.list()) {
      if (ctrl.signal.aborted || b.id === 'llamacpp' || b.kind === 'app' || !b.installed() || !b.supports(m) || !(await b.available(specs)).ok) continue;
      if ((backends.settings().off || {})[b.id]) continue;
      step({ engine: b.id, phase: 'start' });
      try {
        await engine().stop(m.id).catch(() => {}); // free the graphics card for the other engine
        const r = await b.ensure(m);
        results.push({ engine: b.id, ...(await measure(r.base, r.model, ctrl.signal, (s) => step({ engine: b.id, ...s }))) });
        step({ engine: b.id, phase: 'done', ...results[results.length - 1] });
      } catch (e) { results.push({ engine: b.id, error: String(e.message || e).slice(0, 300) }); step({ engine: b.id, phase: 'error', error: e.message }); }
      finally { for (const l of proc.list()) proc.stop(l.key); }
    }
    // 3. quality first, then speed
    const ref = results.find((r) => r.engine === 'llamacpp' && !r.error);
    for (const r of results) {
      if (r.error || !ref || r === ref) continue;
      const lost = Object.keys(ref.checks).filter((k) => ref.checks[k] && !r.checks[k]);
      if (lost.length) r.out = `fails ${lost.join(', ')}`;
    }
    const ok = results.filter((r) => !r.error && !r.out);
    let win = ref || ok[0] || null;
    for (const r of ok) if (win && r.tokPerSec > win.tokPerSec * 1.08) win = r; // must be clearly faster
    const entry = { backend: win ? win.engine : 'llamacpp', at: Date.now(), versions: await versions(), results };
    db().winners[m.id] = entry; db().fails[m.id] = 0; save();
    step({ phase: 'end', winner: entry.backend });
    return entry;
  } finally { running = null; }
}
const cancel = () => { if (running) running.abort(); try { require('../arena').cancel(); } catch {} };

// Stale after an engine update: run again in the background, once per session and model.
const replayed = new Set();
async function replayIfStale(m) {
  const w = db().winners[m.id]; if (!w || replayed.has(m.id) || running) return;
  const v = await versions(); const changed = Object.keys(v).some((k) => w.versions && k in w.versions && w.versions[k] !== v[k]);
  if (!changed) return;
  replayed.add(m.id);
  setTimeout(() => compete(m).catch(() => {}), 3 * 60000).unref();
}

function register(h, send) {
  emit = (e) => send('engines:event', e);
  h('engines:status', () => status());
  h('engines:install', async (id) => { const b = backends.get(id); if (!b || !b.install) throw new Error('Nothing to install'); await b.install((p) => emit({ type: 'install', id, progress: p })); emit({ type: 'install', id, progress: 1, done: true }); return status(); });
  h('engines:setBin', async (id, bin, extra) => { const b = backends.get(id); if (!b || !b.setBin) throw new Error('Unknown engine'); await b.setBin(bin, extra); return status(); });
  h('engines:toggle', async (id, on) => { const s = backends.settings(); backends.setSettings({ off: { ...(s.off || {}), [id]: !on } }); return status(); });
  h('engines:compete', async (id) => { const m = await require('../models').getLocal(id); if (!m) throw new Error('Model not found'); return compete(m); });
  h('engines:cancel', () => cancel());
  h('engines:forget', (id) => { delete db().winners[id]; save(); return status(); });
  h('engines:strataStart', () => backends.get('strata').start());
}
module.exports = { ensure, compete, cancel, status, register, replayIfStale, configure: backends.configure, stopAll: proc.stopAll };
