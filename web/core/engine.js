// Built-in inference engine: llama.cpp `llama-server` (0.3: the process side lives in Rust, src-tauri/src/engine.rs —
// install, fallbacks, launch, /health, stop). This module keeps 0.2's planning (autotune / governor / memory /
// arena) and its fallback chain, and asks the host to run the resulting argv.
const os = require('os');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const system = require('./system');
const store = require('./store');
const memory = require('./memory');
const warm = require('./warm');
const monitor = require('./monitor');
const governor = require('./governor');
const autotune = require('./autotune');
const H = (op, a) => self.host.call('engine.' + op, a);
const hostErr = (e) => { let j = null; try { j = JSON.parse(e.message); } catch {} return j ? new EngineError(j.code || 'UNKNOWN', j.message || j.code, j.detail) : e; };

// Errors carry a stable code the UI turns into a readable card with actions.
class EngineError extends Error {
  constructor(code, message, detail) { super(message); this.code = code; this.detail = detail || ''; }
}
const isNetErr = (e) => /fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network/i.test(String(e && (e.cause && e.cause.code || e.message)));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let emit = () => {};
const state = { status: 'idle', version: null, variant: null, model: null, port: null, progress: null, error: null };
function set(p) { Object.assign(state, p); emit({ ...state }); }

const starting = new Map();
let busy = false;

async function readMeta() { return H('meta').catch(() => null); }
async function writeMeta() { await H('markVerified'); }
const badTags = () => ((store.getSettings().engine || {}).badTags) || [];

// Installs the best working build (Rust walks the fallback list); progress is polled from the host.
async function install({ skip = [] } = {}) {
  busy = true;
  set({ status: 'installing', progress: 0, error: null, errorCode: null });
  const forceCpu = (store.getSettings().engine || {}).variant === 'cpu';
  const tick = setInterval(() => H('status').then((s) => { if (s.status === 'installing') set({ progress: s.progress, build: s.build }); }).catch(() => {}), 300);
  try {
    const meta = await H('install', { skip, badTags: badTags(), forceCpu }).catch((e) => { throw hostErr(e); });
    set({ status: instances.size ? 'ready' : 'idle', version: meta.tag, variant: meta.variant, prevVersion: meta.prev ? meta.prev.tag : null, progress: null, error: null, errorCode: null });
    return meta;
  } catch (e) {
    set({ status: 'error', error: e.message, errorCode: e.code || 'UNKNOWN', errorDetail: e.detail || '', progress: null });
    throw e;
  } finally { clearInterval(tick); busy = false; }
}

async function ensureInstalled() { return (await readMeta()) || install(); }
const freePort = () => H('freePort');
// The host sets PATH / LD_LIBRARY_PATH itself (engine.rs bin_env): nothing to pass from here.
const binEnv = () => undefined;

// ───────────────────────────── options ─────────────────────────────
// Effective options = global engine settings ⊕ the model's own profile.
function optionsFor(model) {
  const s = store.getSettings();
  const prof = (s.modelProfiles || {})[model.id] || {};
  const o = { ...DEFAULT_OPTS, ...(s.engine || {}) };
  for (const k of Object.keys(DEFAULT_OPTS)) if (prof[k] !== undefined && prof[k] !== null && prof[k] !== '') o[k] = prof[k];
  o.preload = prof.preload || 'demand';
  o.idleMinutes = prof.idleMinutes ?? (s.engine || {}).idleMinutes ?? DEFAULT_OPTS.idleMinutes;
  if (ctxOverride.has(model.id)) o.ctx = ctxOverride.get(model.id); // resizeContext(): grown on demand
  return o;
}
const explicitFor = (model) => { const s = store.getSettings(); const e = autotune.explicitKeys(s.engine || {}, (s.modelProfiles || {})[model.id] || {}); if (ctxOverride.has(model.id)) e.ctx = true; return e; };
const ctxOverride = new Map(); // model id → context size asked by resizeContext()
const DEFAULT_OPTS = { ctx: 8192, gpuLayers: -1, threads: 0, flashAttn: 'auto', kvType: 'f16', cpuMoe: 'auto', idleMinutes: 30 };

// eco on battery / thermal pressure (governor), unless the user picked a mode
function energyMode() { return governor.energyMode((store.getSettings().engine || {}).energy || 'auto'); }
// Below normal by default (see governor.processPriority): the desktop stays responsive while a model works.
function applyPriority() { H('priority', { level: governor.processPriority(energyMode()) }).catch(() => {}); }

// Plans a launch: governor budget (headroom for the OS and other apps) + autotune (threads, layers, ctx, KV,
// prompt cache, polling) + the engine build's capabilities. Explicit user values win.
// The embedding table of Gemma 4 E2B/E4B, Qwen4… can stay on the disk: 1.8 GB of memory saved for Fabro Chat, same speed on an SSD.
// true: asked for · undefined: the engine decides (over 4 GB) · false: it goes to memory (old build, hard disk)
async function lazyFor(model, caps, budget) {
  const table = memory.tableOf(model); if (!table || !caps || !caps.flags.has('--lazy-mode')) return false;
  const d = await Promise.race([require('./storage').classify(path.dirname(model.path)).catch(() => null), new Promise((r) => setTimeout(r, 1500, null))]);
  const kind = (d && d.kind) || 'unknown', tight = (model.sizeBytes || 0) / 2 ** 30 > ((budget && budget.ramGB) || 0) * 0.5;
  if (/ssd/.test(kind) || (kind === 'unknown' && tight)) return true;
  return table > 4 * 2 ** 30 ? undefined : false;
}
async function planLaunch(meta, model, o, key, specs) {
  const cpuOnly = meta.variant === 'cpu';
  const sp = cpuOnly ? { ...specs, accel: 'cpu', gpuBudgetGB: 0, unified: false } : specs;
  const [topo, caps, bud, bench] = await Promise.all([
    system.cpuTopology(), autotune.capabilities(meta, binEnv(meta.bin, meta.dir)),
    governor.currentBudget(sp, { exceptKey: key }), o.role ? null : autotune.cachedBench(model, specs, null, meta).catch(() => null),
  ]);
  o = { ...o, lazy: await lazyFor(model, caps, bud) };
  // the accelerator chosen by the arena takes memory too
  const spec = (o._specPairs || (o._bench ? [] : require('./arena').pairsFor(model, o, meta.tag))).find((p) => p[0] === '-md');
  if (spec) { try { model = { ...model, accelBytes: fs.statSync(spec[1]).size }; } catch {} }
  const t = autotune.tune(model, o, { specs: sp, topo, caps, budget: bud, mode: energyMode(), explicit: o._explicit || {}, bench: o._noBench ? null : bench, planFn: memory.plan });
  t.caps = caps;
  return t;
}
// The final argv for a plan (pl may have been changed by the out-of-memory fallbacks).
function argsFor(model, o, pl, port, tuned, safe, meta) {
  let pairs = tuned.pairs.map((p) => p.slice());
  const setv = (f, v) => { const p = pairs.find((x) => x[0] === f); if (p) p[1] = v; };
  setv('-c', pl.ctx); setv('-ngl', pl.ngl);
  if (!pl.cpuMoe) pairs = pairs.filter((p) => p[0] !== '--cpu-moe' && p[0] !== '--n-cpu-moe');
  else if (pairs.some((p) => p[0] === '--n-cpu-moe') && !(pl.nCpuMoe < pl.layers)) pairs = pairs.map((p) => (p[0] === '--n-cpu-moe' ? ['--cpu-moe'] : p));
  if (o.poll !== undefined && o.poll !== null) { pairs = pairs.filter((p) => p[0] !== '--poll'); pairs.push(['--poll', o.poll]); } // benchmark candidates
  if (o.threads > 0 && o._bench) { pairs = pairs.filter((p) => p[0] !== '-t'); pairs.push(['-t', o.threads]); }
  if (!safe && !o._noExtra) for (const [f, v] of tuned.extra || []) { pairs = pairs.filter((p) => p[0] !== f); if (v !== undefined) pairs.push(v === true ? [f] : [f, v]); }
  if (safe) pairs = pairs.filter((p) => !['-ctk', '-ctv', '-cram', '-tb', '--poll', '-b', '-ub', '--lazy-mode'].includes(p[0])).map((p) => (p[0] === '-fa' ? ['-fa', 'auto'] : p));
  // speculative decoding chosen by the arena (arena.js) for this model and build; never in safe mode
  if (!safe) { try { pairs.push(...require('./arena').pairsFor(model, o, meta && meta.tag).map((p) => p.slice())); } catch (e) { console.error('arena', e); } }
  // Réglages › Modèles › Voir plus de paramètres (explicit user values)
  if (!safe) {
    const put = (f, v) => { pairs = pairs.filter((p) => p[0] !== f); if (v !== undefined) pairs.push(v === true ? [f] : [f, v]); };
    if (o.batch > 0) put('-b', o.batch);
    if (o.ubatch > 0) put('-ub', o.ubatch);
    if (o.userThreads > 0) put('-t', o.userThreads);
    if (o.mlock) { if (tuned.caps && !tuned.caps.flags.has('--mlock') && tuned.caps.flags.has('--load-mode')) put('--load-mode', 'mmap+mlock'); else put('--mlock', true); } // renamed at the end of 2026
    // Turbo: a small draft model with the same tokenizer proposes tokens, the big one checks them.
    if (o.draft && fs.existsSync(o.draft) && tuned.caps && tuned.caps.flags) {
      const f = tuned.caps.flags, has = (x) => f.has(x);
      pairs = pairs.filter((p) => !['--spec-type', '-md', '--model-draft', '--spec-draft-n-max', '--draft-max', '--draft', '-ngld', '--gpu-layers-draft', '--n-gpu-layers-draft'].includes(p[0]));
      put(has('-md') ? '-md' : '--model-draft', o.draft);
      const ngld = ['-ngld', '--gpu-layers-draft', '--n-gpu-layers-draft'].find(has); if (ngld && pl.ngl !== 0) put(ngld, 99);
      const dm = ['--spec-draft-n-max', '--draft-max', '--draft'].find(has); if (dm) put(dm, 16);
    }
    // ik_llama.cpp: fused MoE, and the experts in RAM through a tensor override when --cpu-moe is unknown.
    if (meta && meta.engine === 'ik' && tuned.caps && tuned.caps.flags) {
      const f = tuned.caps.flags;
      if (f.has('-fmoe') || f.has('--fused-moe')) put(f.has('-fmoe') ? '-fmoe' : '--fused-moe', true);
      if (pl.cpuMoe && !f.has('--cpu-moe') && (f.has('-ot') || f.has('--override-tensor'))) put(f.has('-ot') ? '-ot' : '--override-tensor', 'exps=CPU');
    }
  }
  const { args, dropped } = autotune.materialize(pairs, port, tuned.caps);
  if (!safe && o.extraArgs) args.push(...String(o.extraArgs).match(/"[^"]*"|\S+/g).map((a) => a.replace(/^"|"$/g, '')));
  if (model.mmproj && !fs.existsSync(model.mmproj)) { const i = args.indexOf('--mmproj'); if (i >= 0) args.splice(i, 2); }
  return { args, dropped };
}

// ───────────────────────────── instances ─────────────────────────────
// key → { key, model, opts, plan, port, proc, status, lastUsed, busy, startedAt }
const instances = new Map();
const keyFor = (model, o) => JSON.stringify([o.engine === 'ik' ? 'ik' : '', o.draft || '', model.path, o.ctx, o.gpuLayers, o.threads, o.flashAttn, o.kvType, o.cpuMoe, o.variant, o.role || 'chat', o._bench ? 'bench' : '', o.spec || '', o.batch || 0, o.ubatch || 0, o.userThreads || 0, !!o.mlock, o.extraArgs || '']);

function loadedList() {
  return [...instances.values()].filter((i) => !i.opts._bench).map((i) => ({
    id: i.model.id, name: i.model.name, port: i.port, status: i.status, mode: i.plan && i.plan.mode,
    vramGB: i.plan && i.plan.vramGB, ramGB: i.plan && i.plan.ramGB, lastUsed: i.lastUsed, busy: i.busy, pinned: i.opts.preload === 'always', pid: i.proc && i.proc.pid,
    ctx: i.plan && i.plan.ctx, auto: i.tuned ? i.tuned.summary : null,
  }));
}
function publish(extra = {}) {
  const ready = [...instances.values()].filter((i) => i.status === 'ready').sort((a, b) => b.lastUsed - a.lastUsed);
  const loading = [...instances.values()].find((i) => i.status === 'loading');
  const base = loading ? { status: 'loading', model: loading.model.name }
    : ready.length ? { status: 'ready', model: ready[0].model.name, port: ready[0].port }
    : state.status === 'error' || state.status === 'installing' ? {} : { status: 'idle', model: null, port: null };
  set({ ...base, ...extra, loaded: loadedList(), energy: energyMode() });
}

async function launch(meta, model, o, key, pl, tuned, safe = false) {
  const port = await freePort();
  const { args, dropped } = argsFor(model, o, pl, port, tuned, safe, meta);
  let slots = ''; // where the start of the prompt is kept between two launches (warm.js)
  if (!safe && !o.role && !o._bench && !model.mmproj && warm.worth(pl) && autotune.has(tuned.caps, '--slot-save-path')) { try { slots = warm.dir(); args.push('--slot-save-path', slots); } catch {} }
  if (!fs.existsSync(model.path)) throw new EngineError('MODEL_FILE', 'The model file is missing (moved or deleted?)', model.path);

  const inst = { key, model, opts: o, plan: pl, port, proc: null, status: 'loading', lastUsed: Date.now(), busy: 0, startedAt: Date.now(), log: [], tuned, args, dropped, slots, tag: `${meta.tag}:${meta.variant}`, kv: tuned.summary.kvType };
  instances.set(key, inst);
  governor.startWatcher();
  publish({ error: null, errorCode: null });
  const r = await H('spawn', { key, name: model.name, args: args.map(String), port, priority: governor.processPriority(energyMode()), flavor: meta.engine || '' }).catch((e) => { instances.delete(key); throw new EngineError('START_FAILED', e.message); });
  inst.proc = { pid: r.pid, exitCode: null, kill: () => H('stop', { key }) };
  if (o._signal) o._signal.addEventListener('abort', () => { H('stop', { key }).catch(() => {}); }, { once: true });
  try {
    await H('wait', { key, timeoutMs: 300000 });
  } catch (e) {
    instances.delete(key);
    if (o._signal && o._signal.aborted) throw new EngineError('ABORTED', 'Cancelled');
    let j = null; try { j = JSON.parse(e.message); } catch {}
    const code = (j && j.code) || 'START_FAILED';
    const msg = { OUT_OF_MEMORY: 'Not enough memory to load this model', ARCH: 'The engine can\'t read this model', MODEL_FILE: 'The engine can\'t read this model',
      BAD_ARGS: 'The engine rejected an option', TIMEOUT: 'Loading the model took too long' }[code] || 'The engine stopped while loading the model';
    throw new EngineError(code, msg, (j && j.detail) || e.message);
  }
  inst.status = 'ready'; inst.lastUsed = Date.now();
  watchExit(inst);
  publish({ version: meta.tag, variant: meta.variant, error: null, errorCode: null });
  return inst;
}
// A ready instance that dies (crash, killed) leaves the list, as the 'exit' handler did in 0.2.
function watchExit(inst) {
  const t = setInterval(async () => {
    if (instances.get(inst.key) !== inst) return clearInterval(t);
    if (!(await H('alive', { key: inst.key }).catch(() => true))) { clearInterval(t); inst.proc.exitCode = 1; instances.delete(inst.key); publish(); }
  }, 5000);
}

async function stopInstance(inst) {
  instances.delete(inst.key);
  // The next plan reads the card's live memory: wait for the release (NVIDIA only, 2.5 s at most).
  const vram = (inst.plan && inst.plan.vramGB) || 0;
  const before = vram > 0.3 ? await monitor.gpuUsed().catch(() => null) : null;
  await H('stop', { key: inst.key }).catch(() => {});
  if (inst.proc) inst.proc.exitCode = 0;
  if (before != null) await monitor.waitFreed(before, vram).catch(() => {});
  publish();
}

// Free memory for `need` by unloading least-recently-used idle models.
// The budget (governor) already counts Fabro's other models as free: evict them until the sum fits.
// A busy model is never evicted: the new load waits for its answer to finish (one heavy job at a time).
async function makeRoom(pl, keepKey, bud) {
  const multi = (store.getSettings().engine || {}).multiModel !== false;
  const others = () => [...instances.values()].filter((i) => i.key !== keepKey);
  const used = () => others().reduce((a, i) => ({ v: a.v + (i.plan?.vramGB || 0), r: a.r + (i.plan?.ramGB || 0) }), { v: 0, r: 0 });
  const over = () => {
    if (!multi && others().length) return true;
    const u = used();
    if (bud.unified) return u.v + pl.vramGB > bud.vramGB + 0.05;
    return (pl.vramGB > 0 && u.v + pl.vramGB > bud.vramGB + 0.05) || u.r + pl.ramGB > bud.ramGB + 0.05;
  };
  const t0 = Date.now();
  while (over()) {
    const victims = others().filter((i) => i.busy === 0).sort((a, b) => (a.opts.preload === 'always') - (b.opts.preload === 'always') || a.lastUsed - b.lastUsed);
    if (victims.length) { await stopInstance(victims[0]); continue; }
    if (!others().length) break; // nothing else of ours is loaded: the plan was accepted as tight or slow
    if (Date.now() - t0 > 10 * 60000) break; // a stuck answer: give up waiting
    await sleep(500); // everything else is busy answering: wait for it rather than overload the machine
  }
}

// Make sure the model is loaded and serving. Returns { port, key }.
async function ensure(model, overrides = {}) {
  const o = { ...optionsFor(model), ...overrides };
  if (!o._explicit) o._explicit = { ...explicitFor(model), ...Object.fromEntries(Object.keys(overrides).filter((k) => !k.startsWith('_') && k in DEFAULT_OPTS).map((k) => [k, true])) };
  if (!o._bench) await yieldBench();
  const key = keyFor(model, o);
  const have = instances.get(key);
  if (have && have.status === 'ready' && have.proc && have.proc.exitCode === null) { have.lastUsed = Date.now(); return have; }
  if (starting.has(key)) return starting.get(key);
  // Same model with other options → replace it.
  for (const i of [...instances.values()]) if (i.model.path === model.path && i.key !== key && i.busy === 0) await stopInstance(i);

  const promise = (async () => {
    const specs = await system.getSpecs();
    // ik_llama.cpp when chosen for this model (Réglages › Modèles › Régler); llama.cpp if it is missing.
    let meta = o.engine === 'ik' ? await H('meta', { flavor: 'ik' }).catch(() => null) : null;
    if (o.engine === 'ik' && !meta) note({ kind: 'engine', model: model.name, text: 'ik_llama.cpp n\'est pas installé : llama.cpp est utilisé.' });
    if (!meta) meta = await ensureInstalled();
    if (!meta.engine && o.variant === 'cpu' && meta.variant !== 'cpu') meta = await install();
    const cpuOnly = meta.variant === 'cpu';
    let tuned = await planLaunch(meta, model, o, key, specs);
    if (tuned.refused) {
      const pl0 = tuned.plan;
      const alt = o.role || o._bench || o._noFallback ? null : await smallerModel(model, cpuOnly ? { ...specs, accel: 'cpu', gpuBudgetGB: 0, unified: false } : specs, key).catch(() => null);
      if (alt) {
        note({ kind: 'fallback', from: model.name, to: alt.name });
        return ensure(alt, { ...overrides, _noFallback: true });
      }
      const e = new EngineError('NO_ROOM', 'This model is far too big for this computer\'s memory',
        `needs ~${(specs.unified ? pl0.vramGB : pl0.ramGB + pl0.vramGB).toFixed(1)} GB, ${governorBudgetText(pl0, specs)} (headroom kept for the system). Try a smaller model or a smaller context.`);
      fail(e); throw e;
    }
    let pl = tuned.plan;
    await makeRoom(pl, key, (await governor.currentBudget(cpuOnly ? { ...specs, accel: 'cpu', gpuBudgetGB: 0, unified: false } : specs, { exceptKey: key })));
    const gpu = !cpuOnly && pl.ngl !== 0;
    const launch0 = (opts, plan, safe) => launch(meta, model, opts, key, plan, tuned, safe);
    try {
      const inst = await launch0(o, pl);
      if (!meta.verified && !meta.engine) { meta.verified = true; await writeMeta(meta); }
      if (tuned.slow && !o.role && !o._bench) note({ kind: 'slow', model: model.name });
      return inst;
    } catch (e1) {
      if (['MODEL_FILE', 'ARCH'].includes(e1.code)) { fail(e1); throw e1; }
      if (e1.code === 'BAD_ARGS') { // older/newer engine without an option: retry with the safest set
        try { return await launch0({ ...o, flashAttn: 'auto', kvType: 'f16' }, { ...pl, cpuMoe: false }, true); } catch {}
      }
      // Out of memory: offload fewer layers, then a smaller context.
      if (e1.code === 'OUT_OF_MEMORY' && gpu) {
        if (pl.cpuMoe && pl.nCpuMoe < pl.layers) { try { return await launch0({ ...o, _noExtra: true }, { ...pl, nCpuMoe: pl.layers }); } catch (e) { if (e.code !== 'OUT_OF_MEMORY') { fail(e); throw e; } } }
        else if (tuned.extra && tuned.extra.length) { try { return await launch0({ ...o, _noExtra: true }, pl); } catch {} }
        const steps = [Math.floor(pl.layers * 0.6), Math.floor(pl.layers * 0.3), 0].filter((n) => n < (pl.ngl > 900 ? pl.layers + 1 : pl.ngl));
        for (const ngl of steps) {
          try { return await launch0(o, { ...pl, ngl, cpuMoe: false, mode: ngl ? 'split' : 'cpu' }); } catch (e) { if (e.code !== 'OUT_OF_MEMORY') break; }
        }
        if (pl.ctx > 4096) { try { return await launch0(o, { ...pl, ngl: 0, ctx: 4096, cpuMoe: false, mode: 'cpu' }); } catch {} }
        fail(e1); throw e1;
      }
      // A freshly updated build that never loaded a model: roll back to the previous one.
      if (!meta.engine && !meta.verified && meta.prev && fs.existsSync(meta.prev.bin)) {
        try {
          const back = await rollback(`auto: ${e1.code}`);
          tuned = await planLaunch(back, model, o, key, specs);
          const inst = await launch(back, model, o, key, pl, tuned, true);
          return inst;
        } catch { /* keep going */ }
      }
      // GPU build misbehaves: same build on CPU, then the next build.
      // ik_llama.cpp fails here: same model on llama.cpp.
      if (meta.engine && !o._noFallback) { note({ kind: 'engine', model: model.name, text: 'ik_llama.cpp n\'a pas pu charger ce modèle : llama.cpp est utilisé.' }); instances.delete(key); return ensure(model, { ...overrides, engine: 'llama', _noFallback: true }); }
      if (gpu) {
        try { return await launch0(o, { ...pl, ngl: 0, cpuMoe: false, mode: 'cpu' }); } catch { /* next build */ }
        try { meta = await install({ skip: [meta.build || meta.variant] }); tuned = await planLaunch(meta, model, o, key, specs); return await launch(meta, model, o, key, tuned.plan, tuned); }
        catch (e2) { fail(e2); throw e2; }
      }
      fail(e1); throw e1;
    }
  })();
  starting.set(key, promise);
  let inst;
  try { inst = await promise; } finally { starting.delete(key); }
  if (!o.role && !o._bench) setTimeout(() => require('./storage').check(model).catch(() => {}), 1500); // slow disk? (once per model)
  return inst;
}
// A short notice for the window (shown once): a smaller model was loaded instead, or this one runs from the disk.
function note(n) { set({ notice: { ...n, at: Date.now() } }); }
// The biggest installed chat model, smaller than `model`, that this computer runs without reading from the disk.
async function smallerModel(model, sp, key) {
  const size = (m) => m.sizeBytes || 0;
  const list = (await require('./models').listLocal()).filter((m) => m.id !== model.id && fs.existsSync(m.path) && size(m) > 0 && size(m) < (size(model) || Infinity)
    && !/embed|rerank|bge-|nomic|whisper|tts|kokoro/i.test(`${m.name} ${m.file || ''} ${m.kind || ''} ${m.role || ''}`)).sort((a, b) => size(b) - size(a));
  if (!list.length) return null;
  const bud = await governor.currentBudget(sp, { exceptKey: key });
  let ok = null;
  for (const m of list) {
    const f = governor.fitPlan(memory.plan, m, { ...optionsFor(m), kvOk: true }, sp, bud, { explicit: explicitFor(m) });
    if (f.fits || f.tight) return m;
    if (!ok && !f.refused) ok = m;
  }
  return ok;
}
function governorBudgetText(pl, specs) { return specs.unified ? `${pl.budgetGB} GB usable` : `${pl.ramBudgetGB} GB RAM / ${pl.budgetGB} GB video memory usable`; }
function fail(e) { set({ status: 'error', error: e.message, errorCode: e.code || 'UNKNOWN', errorDetail: e.detail || '', loaded: loadedList() }); }

// Request accounting: busy models are never evicted, and idle timers start after the answer.
function acquire(inst) { inst.busy++; inst.lastUsed = Date.now(); }
function release(inst) { inst.busy = Math.max(0, inst.busy - 1); inst.lastUsed = Date.now(); publish(); if (!inst.busy) autotune.scheduleIdleCheck(); }

async function stop(id) {
  const list = [...instances.values()].filter((i) => !id || i.model.id === id);
  await Promise.all(list.map(stopInstance));
  if (!id) publish({ status: 'idle' });
}

// Unload idle models after their timeout (0 = never). Preload "always" models are kept.
function idleSweep() {
  const now = Date.now();
  for (const i of instances.values()) {
    if (i.status !== 'ready' || i.busy || i.opts.preload === 'always') continue;
    const m = Number(i.opts.idleMinutes);
    if (m > 0 && now - i.lastUsed > m * 60000) stopInstance(i);
  }
}

// Load "at startup" / "always in memory" models once the app is up.
async function preloadAll(listLocal) {
  const s = store.getSettings();
  const profiles = s.modelProfiles || {};
  const ids = Object.keys(profiles).filter((id) => ['startup', 'always'].includes(profiles[id].preload));
  if (!ids.length || !(await readMeta())) return;
  for (const m of (await listLocal()).filter((x) => ids.includes(x.id))) {
    try { await ensure(m); } catch { /* reported via status */ }
  }
}

// ───────────────────────────── rollback & updates ─────────────────────────────
async function rollback(reason = 'manual') {
  await stop();
  const r = await H('rollback', { reason, badTags: badTags() }).catch((e) => { throw hostErr(e); });
  await store.setSettings({ engine: { badTags: r.badTags } });
  set({ version: r.meta.tag, variant: r.meta.variant, error: null, errorCode: null, prevVersion: null });
  return r.meta;
}

// Auto-update the engine when nothing is loaded.
async function checkUpdate() {
  if (busy || instances.size) return { updated: false, reason: 'busy' };
  const meta = await readMeta();
  if (!meta) return { updated: false, reason: 'not-installed' };
  const tag = await H('latestTag', { badTags: badTags() }).catch((e) => { throw hostErr(e); });
  if (!tag || tag === meta.tag) return { updated: false, version: meta.tag };
  const m = await install();
  return { updated: true, version: m.tag, from: meta.tag };
}

// ───────────────────────────── context resizing (for the growing context window) ─────────────────────────────
// Relaunches the same model with a bigger (or smaller) context. The conversation lives in the app, not in the
// server, so nothing is lost: only llama-server's prompt cache is rebuilt on the next request. Waits for the
// current answer of that model to finish. Returns { ctx, port, key, plan }.
async function resizeContext(model, newCtx, { timeoutMs = 10 * 60000 } = {}) {
  const max = await maxContext(model);
  const ctx = Math.max(512, Math.min(Math.round(newCtx), max.max || newCtx));
  ctxOverride.set(model.id, ctx);
  const t0 = Date.now();
  while ([...instances.values()].some((i) => i.model.id === model.id && i.busy > 0) && Date.now() - t0 < timeoutMs) await sleep(250);
  const inst = await ensure(model);
  return { ctx: inst.plan.ctx, port: inst.port, key: inst.key, plan: inst.plan, requested: newCtx, limitedBy: ctx < newCtx ? max.limitedBy : null };
}
function resetContext(model) { ctxOverride.delete(model.id); }
// Largest context this machine can give the model within the governor's headroom:
// { max, fullGpu (largest with every layer still on the GPU, null without GPU), ctxTrain, current, limitedBy }
async function maxContext(model) {
  const specs = await system.getSpecs();
  const meta = await readMeta();
  const cpuOnly = !meta || meta.variant === 'cpu';
  const sp0 = cpuOnly ? { ...specs, accel: 'cpu', gpuBudgetGB: 0, unified: false } : specs;
  const mine = [...instances.values()].find((i) => i.model.id === model.id && !i.opts._bench);
  const bud = await governor.currentBudget(sp0, { exceptKey: mine && mine.key });
  const o = { ...optionsFor(model) };
  const sp = { ...sp0, gpuBudgetGB: bud.vramGB, ramBudgetGB: bud.ramGB };
  const shape = memory.shapeOf(model.path) || {};
  const train = shape.ctxTrain || 131072;
  const fitsAt = (ctx, needGpu) => {
    const p = memory.plan(model, { ...o, ctx }, sp);
    if (needGpu && p.mode !== 'gpu' && p.mode !== 'moe') return false;
    return sp0.unified ? p.vramGB <= bud.vramGB : p.ramGB <= bud.ramGB && (p.mode === 'cpu' || p.vramGB <= bud.vramGB + 0.05);
  };
  const search = (needGpu) => {
    let lo = 0, hi = Math.floor(train / 256);
    if (!fitsAt(256, needGpu)) return null;
    while (lo < hi) { const mid = Math.ceil((lo + hi + 1) / 2); if (fitsAt(mid * 256, needGpu)) lo = mid; else hi = mid - 1; }
    return lo * 256;
  };
  const max = search(false) || 0;
  const fullGpu = cpuOnly ? null : search(true);
  return { max, fullGpu, ctxTrain: shape.ctxTrain || null, current: mine ? mine.plan.ctx : null, limitedBy: max >= train ? 'model' : 'memory', budget: { ramGB: bud.ramGB, vramGB: bud.vramGB } };
}

// ───────────────────────────── autotune hooks ─────────────────────────────
async function yieldBench() {
  const arena = require('./arena'), on = () => autotune.status().running || arena.status().running;
  if (!on()) return;
  autotune.cancel(); arena.cancel();
  for (let i = 0; i < 100 && on(); i++) await sleep(100);
}
const benchApi = {
  async meta() { return readMeta(); },
  // the most recently used local chat model that has no measured profile yet
  async benchTarget() {
    const meta = await readMeta(); if (!meta) return null;
    const specs = await system.getSpecs();
    const recent = [...instances.values()].filter((i) => !i.opts._bench && !i.opts.role && !i.busy).sort((a, b) => b.lastUsed - a.lastUsed);
    for (const i of recent) if (!(await autotune.cachedBench(i.model, specs, null, meta))) return { model: i.model };
    for (const i of recent) if (!meta.engine && !require('./arena').resultFor(i.model, meta.tag)) return { model: i.model, arena: true };
    return null;
  },
  async benchInfo(model) {
    const meta = await readMeta(); const specs = await system.getSpecs(); const topo = await system.cpuTopology();
    const o = { ...optionsFor(model), _explicit: explicitFor(model), _noBench: true };
    const t = await planLaunch(meta, model, o, 'bench', specs);
    return { specs, topo, meta, base: t.summary, gpuFull: t.plan.mode === 'gpu' || t.plan.mode === 'moe', ways: t.ways };
  },
  // launches a throwaway server of `model` with candidate settings (stops the idle copy of the same model first)
  async benchLaunch(model, cand, signal) {
    for (const i of [...instances.values()]) if (i.model.path === model.path && !i.busy) { benchApi._was = benchApi._was || i.model; await stopInstance(i); }
    const inst = await ensure(model, { threads: cand.threads, poll: cand.poll, sharing: cand.sharing, ctx: cand.ctx, spec: cand.spec, _specPairs: cand._specPairs, _bench: true, _noBench: true, _signal: signal, preload: 'demand' });
    return { port: inst.port, stop: () => stopInstance(inst) };
  },
  async afterBench(model) {
    const was = benchApi._was; benchApi._was = null;
    if (was && governor.isIdle(0)) await ensure(was).catch(() => {}); // back to where the user left it, now tuned
  },
};

async function init(emitter) {
  emit = emitter;
  governor.init({
    powerMonitor: null, // 0.3: battery / thermal events come later from the Rust host
    engine: {
      instances: () => [...instances.values()].filter((i) => i.status === 'ready').map((i) => ({ key: i.key, model: i.model, plan: i.plan, busy: i.busy, lastUsed: i.lastUsed, pinned: i.opts.preload === 'always', pid: i.proc && i.proc.pid, _inst: i })),
      unload: (v) => stopInstance(v._inst),
    },
  });
  autotune.init(benchApi);
  governor.on('energy', () => { for (const i of instances.values()) applyPriority(i); publish(); });
  const meta = await readMeta();
  if (meta) set({ version: meta.tag, variant: meta.variant, prevVersion: meta.prev ? meta.prev.tag : null });
  setInterval(idleSweep, 30000);
}

function setEnergy() { for (const i of instances.values()) applyPriority(i); publish(); }

let logTail = [];
const refreshLog = () => H('logs').then((l) => { logTail = l; }).catch(() => {});
const getStatus = () => { refreshLog(); return { ...state, loaded: loadedList(), energy: energyMode(), log: logTail.slice(-60) }; };
const diagnostics = async () => (await refreshLog(), { state: { ...state }, loaded: loadedList(), log: logTail.slice(-80), meta: await readMeta(), specs: await system.getSpecs() });
const logs = async () => { await refreshLog(); return logTail.slice(); };
function find(id) { return [...instances.values()].find((i) => i.model.id === id && i.status === 'ready') || null; }

// argv of a loaded model (diagnostics / "what was chosen and why")
function tuning(id) {
  const i = [...instances.values()].find((x) => x.model.id === id && !x.opts._bench);
  return i ? { summary: i.tuned && i.tuned.summary, why: i.tuned && i.tuned.why, args: i.args, dropped: i.dropped, plan: i.plan } : null;
}
module.exports = { init, ensure, acquire, release, stop, install, checkUpdate, rollback, getStatus, diagnostics, logs, preloadAll, setEnergy, optionsFor, find, EngineError,
  resizeContext, resetContext, maxContext, tuning, readMeta, benchApi, instancesList: () => [...instances.values()] };
