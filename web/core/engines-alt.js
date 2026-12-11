// Fabro — moteurs optimisés (Réglages › Modèles › Moteurs) : ik_llama.cpp et ExLlamaV3 (TabbyAPI), installés
// par Fabro depuis la release « engines » de notre dépôt (alt.rs, tabby.rs) ; emplacement de chaque moteur et
// des données de Strata ; modèles EXL3 (Hugging Face) et modèles brouillons pour le mode Turbo.
const path = require('path');
const store = require('./store');
const models = require('./models');

const H = (ch, fn) => self.ipc.handle(ch, (_e, ...a) => fn(...a));
const host = (op, a = {}) => self.host.call(op, a);

async function status() {
  const [ik, tabby, places, strata] = await Promise.all([
    host('alt.meta', { name: 'ik' }).catch(() => null), host('tabby.status').catch(() => ({})),
    host('places.get').catch(() => ({})), host('strata.meta').catch(() => null),
  ]);
  const dirs = Object.fromEntries((places.engines || []).map((e) => [e.name, e]));
  return {
    ik: { installed: !!ik, version: ik && ik.tag, variant: ik && ik.variant, dir: dirs.ik },
    tabby: { ...tabby, dir: dirs.tabby },
    strata: { installed: !!strata, dir: dirs.strata, data: strata && strata.dataDir },
  };
}

// Progress of an install: the UI polls it (alt.rs and tabby.rs publish the same shape).
async function install(name, opts = {}) {
  if (!['ik', 'tabby'].includes(name)) throw new Error('Moteur inconnu');
  let done = false;
  const tick = setInterval(async () => { if (done) return; const p = await host('alt.progress').catch(() => null); if (p) self.ui('engines', { id: name, progress: p }); }, 600);
  try { return await host('alt.install', { name, forceCpu: !!opts.forceCpu }); }
  finally { done = true; clearInterval(tick); }
}

// GGUF models that can serve as a draft for `model` (Turbo): same architecture family and vocabulary, much
// smaller. Read from the GGUF headers (gguf.js).
async function drafts(modelId) {
  const list = (await models.listLocal()).filter((m) => m.path && /\.gguf$/i.test(m.path) && m.role !== 'mmproj' && m.role !== 'embed');
  modelId = String(modelId).replace(/^x:/, '');
  const target = list.find((m) => m.id === modelId) || list.find((m) => m.catalogId === 'fabro-' + modelId);
  if (!target) return [];
  const gguf = require('./gguf');
  const info = async (m) => {
    try {
      const { kv } = gguf.readMeta(m.path), arch = kv['general.architecture'] || '';
      const toks = kv['tokenizer.ggml.tokens'];
      return { arch, pre: kv['tokenizer.ggml.pre'] || kv['tokenizer.ggml.model'] || '', vocab: kv[arch + '.vocab_size'] || (toks && toks.length) || 0 };
    } catch { return {}; }
  };
  const t = await info(target);
  const out = [];
  for (const m of list) {
    if (m.id === target.id || !(m.sizeBytes < (target.sizeBytes || Infinity) / 2)) continue;
    const i = await info(m);
    const ok = t.pre && i.pre === t.pre && t.vocab && i.vocab && Math.abs(t.vocab - i.vocab) <= 128;
    if (ok) out.push({ id: m.id, name: m.name, path: m.path, sizeGB: +((m.sizeBytes || 0) / 1e9).toFixed(1) });
  }
  return out;
}

// EXL3 on Hugging Face: repos named or tagged exl3, the branches are the bits per weight.
async function exl3Search(q) {
  const u = new URL('https://huggingface.co/api/models');
  u.searchParams.set('search', String(q || '').slice(0, 60) + ' exl3');
  u.searchParams.set('limit', '20'); u.searchParams.set('sort', 'downloads');
  let r = await fetch(u); let list = r.ok ? await r.json() : [];
  if (!list.length) { u.searchParams.set('search', String(q || '').slice(0, 60)); u.searchParams.set('filter', 'exl3'); r = await fetch(u); list = r.ok ? await r.json() : []; }
  return list.filter((m) => /exl3/i.test(m.id) || (m.tags || []).includes('exl3')).map((m) => ({ repo: m.id, downloads: m.downloads || 0 }));
}

function init() {
  H('alt:status', status);
  H('alt:install', install);
  H('alt:remove', async (name) => { await host('alt.remove', { name }); return status(); });
  // a folder chosen in the picker (purpose env), or null for the default place
  H('alt:setDir', async (name, dir) => { if (name === 'strata') await require('./engines-ext').B.strata.stop().catch(() => {}); if (name === 'tabby') await host('tabby.stop'); await host('places.setEngine', { name, path: dir || null }); return status(); });
  H('alt:strataData', async (dir) => { await require('./engines-ext').B.strata.stop().catch(() => {}); await host('strata.setData', { path: dir || null }); return status(); });
  H('alt:drafts', drafts);
  H('exl3:search', exl3Search);
  H('exl3:variants', (repo) => host('tabby.variants', { repo }));
  H('exl3:download', async ({ repo, rev, library }) => {
    const lib = (await models.librariesView()).find((l) => l.id === (library || store.getSettings().defaultLibrary || 'default')) || (await models.librariesView())[0];
    let done = false;
    const tick = setInterval(async () => { if (done) return; const p = await host('tabby.dlProgress').catch(() => null); if (p) self.ui('engines', { id: 'exl3-dl', progress: p }); }, 700);
    try { return await host('tabby.download', { repo, rev, library: lib.path }); }
    finally { done = true; clearInterval(tick); }
  });
  H('exl3:list', async () => host('tabby.list', { libraries: (await models.librariesView()).map((l) => l.path) }));
  H('exl3:opts', async (model, o) => { const e = store.getSettings().engines || {}; const all = { ...(e.exl3Opts || {}) }; all[model] = { ...(all[model] || {}), ...o }; await store.setSettings({ engines: { ...e, exl3Opts: all } }); return all[model]; });
}

module.exports = { init, status, drafts, exl3Search, _path: path };
