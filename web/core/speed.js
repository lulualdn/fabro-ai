// Fabro — makes an installed model faster on this computer, and proves it.
//   offer()    the small accelerator file made for a model, when one exists (llama.cpp's MTP / DFlash / EAGLE-3 drafts)
//   add()      downloads it next to the model
//   measure()  tries the settings, then the accelerators, on this computer; the fastest is used from then on
// A measure nobody asked for only runs when the computer is idle and plugged in, and stops at the first message.
const fs = require('fs');
const path = require('path');
const engine = require('./engine');
const models = require('./models');
const arena = require('./arena');
const autotune = require('./autotune');
const governor = require('./governor');
const system = require('./system');
const { downloadFile } = require('./download');

// Accelerators published in another repository than the model. Checked by hand on Hugging Face (December 2026).
const ELSEWHERE = {
  'unsloth/gpt-oss-20b-GGUF': { repo: 'EntityDeletr/gpt-oss-20b-DFlash-GGUF', file: 'gpt-oss-20b-DFlash.gguf', kind: 'dflash', bytes: 598561600, license: 'Apache 2.0' },
};
const seen = new Map(); // repo → its accelerators
async function known(repo) {
  if (!repo) return [];
  if (!seen.has(repo)) { const p = models.repoFiles(repo).then((r) => [...(r.accel || []).map((a) => ({ repo, ...a })), ...(ELSEWHERE[repo] ? [ELSEWHERE[repo]] : [])]); seen.set(repo, p); p.catch(() => seen.delete(repo)); }
  return seen.get(repo);
}
// The lightest one of a kind this model has not tried yet: a draft must stay small to be worth its memory.
async function offer(m) {
  if (!m || m.imported || !m.repo) return null;
  const tried = new Set((m.accel || []).map((a) => a.kind)), list = (await known(m.repo)).filter((a) => !tried.has(a.kind) && a.bytes > 0 && a.bytes < Math.min(2e9, (m.sizeBytes || 0) * 0.15) && !/BF16|F16|F32/.test(a.file));
  return list.sort((a, b) => a.bytes - b.bytes)[0] || null;
}

let busy = null; // { id, step, ctrl }
const tell = (d) => self.ui('speed', d);
async function add(m, a = null) {
  a = a || await offer(m); if (!a) throw new Error('Pas d\'accélérateur connu pour ce modèle.');
  if (busy) throw new Error('Une opération est déjà en cours.');
  const dest = path.join(path.dirname(m.path), path.basename(a.file)), ctrl = new AbortController(); busy = { id: m.id, ctrl, step: 'download' };
  try {
    const had = fs.existsSync(dest); if (!had) await downloadFile(`https://huggingface.co/${a.repo}/resolve/main/${a.file.split('/').map(encodeURIComponent).join('/')}?download=true`, dest, { signal: ctrl.signal, sha256: a.sha || undefined, onProgress: (n) => tell({ id: m.id, step: 'download', part: Math.min(1, n / a.bytes) }) });
    const size = fs.statSync(dest).size; if (Math.abs(size - a.bytes) > 1024) { if (had) throw new Error(`Un autre fichier porte déjà ce nom : ${path.basename(dest)}.`); fs.rmSync(dest, { force: true }); throw new Error('Téléchargement incomplet. Réessaie.'); }
    await models.patch(m.id, (x) => { x.accel = [...(x.accel || []).filter((y) => y.path !== dest), { kind: a.kind, path: dest, bytes: size, repo: a.repo, sha: a.sha || '' }]; });
    const meta = await engine.readMeta().catch(() => null); if (meta) arena.forget(m, meta.tag); // to be measured again
    return true;
  } finally { busy = null; tell({ id: m.id, step: 'end' }); }
}

const find = async (id) => { const m = (await models.listLocal()).find((x) => x.id === id); if (!m) throw new Error('Modèle introuvable.'); return m; };
async function measure(id) {
  const m = await find(id), meta = await engine.readMeta(); if (!meta) throw new Error('Le moteur n\'est pas encore installé. Envoie un premier message.');
  if (busy || arena.status().running || autotune.status().running) throw new Error('Une mesure est déjà en cours.');
  if (engine.instancesList().some((i) => i.busy)) throw new Error('Attends la fin de la réponse en cours.');
  busy = { id, step: 'settings' };
  try {
    tell({ id, step: 'settings' }); const s = await autotune.run(m, { reason: 'manual' });
    if (s && (s.aborted || s.failed)) return get(id);
    tell({ id, step: 'accel' }); await arena.run(m, engine.benchApi, { onStep: (x) => tell({ id, step: 'accel', label: x.label, phase: x.phase, tokPerSec: x.tokPerSec }) });
    return get(id);
  } finally { busy = null; engine.benchApi.afterBench(m).catch(() => {}); tell({ id, step: 'end' }); }
}
function cancel() { if (busy && busy.ctrl) busy.ctrl.abort(); autotune.cancel(); arena.cancel(); return true; }

async function get(id) {
  const m = await find(id), meta = await engine.readMeta().catch(() => null), specs = await system.getSpecs();
  const bench = meta ? await autotune.cachedBench(m, specs, null, meta).catch(() => null) : null, a = meta ? arena.resultFor(m, meta.tag) : null, base = a && a.results.find((r) => r.id === 'base' && !r.error);
  const o = await offer(m).catch(() => null), t = engine.tuning(m.id);
  return {
    id, running: busy && busy.id === id ? busy.step : null, engine: meta && { tag: meta.tag, variant: meta.variant },
    layout: t && t.summary ? { mode: t.summary.mode, layers: t.summary.layersOnGpu, threads: t.summary.threads, ctx: t.summary.ctx } : null,
    settings: bench ? { tokPerSec: bench.tokPerSec, sharing: bench.sharing || null, at: bench.at } : null,
    accel: (m.accel || []).map((x) => ({ kind: x.kind, bytes: x.bytes })), offer: o && { kind: o.kind, bytes: o.bytes, repo: o.repo },
    result: a && { at: a.at, winner: a.winner, base: base ? base.tokPerSec : null, best: (a.results.find((r) => r.id === a.winner) || {}).tokPerSec || null, rows: a.results.map((r) => ({ id: r.id, label: r.label, tokPerSec: r.tokPerSec || null, by: (r.runs || []).map((x) => [x.id, x.tokPerSec]), out: r.out || (r.error ? 'ne démarre pas' : null) })) },
  };
}

// After an install from Fabro: an accelerator under 150 MB comes along (the user just accepted a model 30 times bigger).
function onDownloaded(entry) { setTimeout(async () => { try { const m = await find(entry.id), o = await offer(m); if (o && o.repo === m.repo && o.bytes < 150e6 && !(m.accel || []).length && !busy) await add(m, o); } catch (e) { console.warn('accelerator', e.message); } }, 1500); }

function init() {
  governor.on('demand', () => { if (!busy) arena.cancel(); });
}
const addTo = async (id) => { await add(await find(id)); return get(id); };
module.exports = { init, offer, add, addTo, measure, get, cancel, onDownloaded, ELSEWHERE };
