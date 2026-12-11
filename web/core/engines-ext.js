// Moteurs externes : Ollama (option) et Strata (bêta). Fabro ne les lance pas comme llama-server : ils ont leurs
// propres modèles et un serveur compatible OpenAI. Le cœur leur parle à travers le relais Rust (relay.rs), parce
// que la webview ne lit pas les réponses d'un serveur local sans en-têtes CORS.
// Strata (github.com/Niko1221/Strata, MIT) : gros modèles MoE répartis carte graphique + RAM + SSD. Fabro l'installe
// et le lance lui-même, comme llama.cpp (src-tauri/src/strata.rs). Bêta, pas d'audit de sécurité externe : désactivé
// par défaut, installé seulement après un oui explicite.
const STRATA_MODELS = [
  { family: 'qwen4-35b-a3b', model: 'Compact', name: 'Qwen4 35B-A3B · Compact', about: 'Carte graphique de 12 à 16 Go, 24 Go de RAM.' },
  { family: 'inkling-2-mini', model: 'SQ-10', name: 'Inkling-2 Mini · SQ-10', about: 'Carte graphique de 12 Go.' },
  { family: 'qwen4-35b-a3b', model: 'Balanced', name: 'Qwen4 35B-A3B · Balanced', about: 'Carte graphique de 24 Go.' },
  { family: 'hy4-flash', model: 'SQ-64', name: 'Hy4-Flash · SQ-64', about: '64 Go de RAM et une carte de 8 Go ou plus.' },
];
const path = require('path');
const paths = require('./paths');
const store = require('./store');

const http = (url, o = {}) => self.host.call('http.request', { url, timeoutMs: 3000, ...o });
const win = () => (self.host.callSync('sys.paths') || {}).platform === 'win32';
const cfg = () => store.getSettings().engines || {};
let relayPort = null;
async function relay() { return (relayPort = relayPort || await self.host.call('relay.port', {})); }

const B = {
  ollama: {
    id: 'ollama', name: 'Ollama', port: 11434, prefix: 'o:',
    find: () => self.host.call('sys.which', { names: ['ollama', 'ollama.exe'], dirs: ['%LOCALAPPDATA%/Programs/Ollama', '/usr/local/bin', '/opt/homebrew/bin'] }),
    async running() { try { return (await http('http://127.0.0.1:11434/api/version')).status === 200; } catch { return false; } },
    async models() {
      const r = await http('http://127.0.0.1:11434/api/tags', { timeoutMs: 5000 });
      return (JSON.parse(r.body).models || []).map((m) => ({ id: m.name, name: m.name, sizeGB: +((m.size || 0) / 1e9).toFixed(1), ctx: 8192 }));
    },
    async start() { const bin = await this.find(); if (!bin) throw new Error('Ollama n\'est pas installé.'); await self.host.call('proc.spawn', { cmd: bin, args: ['serve'] }); },
  },
  strata: {
    id: 'strata', name: 'Strata', port: 8080, prefix: 's:', beta: true, internal: true,
    meta: () => self.host.call('strata.meta', {}),
    async find() { const m = await this.meta(); return m && m.bin ? m.bin : null; },
    port_: () => +((cfg().strataPort) || 8080),
    async running() { try { return (await http(`http://127.0.0.1:${this.port_()}/v1/models`)).status === 200; } catch { return false; } },
    async models() {
      const r = await http(`http://127.0.0.1:${this.port_()}/v1/models`, { timeoutMs: 5000 });
      return (JSON.parse(r.body).data || []).map((m) => ({ id: m.id, name: 'Strata · ' + m.id, sizeGB: 0, ctx: 32768 }));
    },
    // `strata …` with its output line by line; resolves with all of it when the command ends.
    async run(args, onLine = () => {}) {
      const m = await this.meta(); if (!m) throw new Error('Strata n\'est pas installé.');
      const cmd = /\.(cmd|bat)$/i.test(m.bin) ? { cmd: 'cmd.exe', args: ['/C', m.bin, ...args] } : { cmd: m.bin, args };
      const p = await self.host.call('proc.spawn', { ...cmd, env: { PYTHONIOENCODING: 'utf-8', NO_COLOR: '1' } });
      let out = '', buf = '', code = 0;
      for (;;) {
        const o = await self.host.call('proc.read', { id: p.id, waitMs: 15000 });
        const chunk = o.out + o.err; out += chunk; buf += chunk;
        let i; while ((i = buf.search(/[\r\n]/)) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) onLine(l); }
        if (o.exited) { code = o.code || 0; break; }
      }
      return { out, code };
    },
    // Fabro Lion (Qwen4-35B-A3B, a Strata family): the GGUF Fabro already downloaded, used in place (no new download).
    async lionPick() {
      const lion = (require('../presets/fabro-models.json').models || []).find((m) => m.key === 'lion');
      const m = lion && (await require('./models').listLocal()).find((x) => x.repo === lion.repo && x.role !== 'mmproj');
      return m ? { fabro: 'lion', path: (m.parts && m.parts[0]) || m.path, name: 'Fabro Lion 1 (déjà téléchargé)', about: 'Ton fichier Lion, sans nouveau téléchargement.' } : null;
    },
    flags(pick) { const tail = ['--access', 'local', '--port', String(this.port_()), '--no-api-key', '--data-dir', '__DATA__', '--yes', '--no-tui'];
      if (pick.path) return ['--model-path', pick.path, '--custom-label', 'Fabro Lion 1', ...tail];
      return ['--family', pick.family, '--model', pick.model, '--access', 'local', '--port', String(this.port_()), '--no-api-key', '--data-dir', '__DATA__', '--yes', '--no-tui']; },
    async args(pick) { if (pick && pick.fabro === 'lion' && !pick.path) pick = await this.lionPick() || pick; const m = await this.meta(); return this.flags(pick).map((x) => (x === '__DATA__' ? m.dataDir : x)); },
    async plan(pick) {
      const r = await this.run(['launch', '--plan', '--output', 'json', ...(await this.args(pick))]);
      const j = JSON.parse(r.out.slice(r.out.indexOf('{')));
      if (!j.ok) throw new Error(j.error && j.error.message || 'Plan impossible');
      return { title: j.plan.model && j.plan.model.title, gb: j.plan.download && j.plan.download.gb, warnings: j.plan.warnings || [] };
    },
    async launch(pick, onLine) {
      const r = await this.run(['launch', ...(await this.args(pick))], onLine);
      if (r.code) throw new Error('Strata n\'a pas démarré :\n' + r.out.slice(-600));
      return true;
    },
    async start() { const pick = cfg().strataModel; if (!pick) throw new Error('Choisis d\'abord un modèle Strata (Réglages › Modèles › Moteurs).'); return this.launch(pick, (l) => self.ui('engines', { id: 'strata', line: l })); },
    async stop() { return this.run(['launch', '--stop']); },
    async install() {
      const p = self.host.call('strata.install', {});
      const t = setInterval(async () => { const s = await self.host.call('strata.progress', {}).catch(() => null); if (s) self.ui('engines', { id: 'strata', ...s }); }, 500);
      try { return await p; } finally { clearInterval(t); }
    },
  },
};

// ExLlamaV3 (TabbyAPI, NVIDIA): EXL3 model folders kept in the model libraries (<lib>/exl3/…). Fabro starts
// TabbyAPI on the chosen one when a chat needs it (tabby.rs). Listed even when stopped.
B.exl3 = {
  id: 'exl3', name: 'ExLlamaV3', prefix: 'e3:', always: true, internal: true,
  st: () => self.host.call('tabby.status', {}),
  async find() { return (await this.st()).installed ? 'tabby' : null; },
  async running() { try { return !!(await this.st()).running; } catch { return false; } },
  port_() { return this._port; },
  libs: async () => (await require('./models').librariesView()).map((l) => l.path),
  async models() {
    if (!(await this.find())) return [];
    const list = await self.host.call('tabby.list', { libraries: await this.libs() });
    return list.map((m) => ({ id: m.path, name: (m.repo ? String(m.repo).split('/')[1] : m.name) + (m.rev && m.rev !== 'main' ? ' ' + m.rev : ''), sizeGB: +((m.size || 0) / 1e9).toFixed(1), ctx: 32768 }));
  },
  async ensure(model) {
    const c = ((store.getSettings().engines || {}).exl3Opts || {})[model] || {};
    const r = await self.host.call('tabby.start', { model, ctx: c.ctx || 16384, cacheMode: c.cache || 'Q8', cpuMoeLayers: c.cpuMoe || 0 });
    this._port = r.port;
  },
  async stop() { await self.host.call('tabby.stop', {}); },
};

// What the Réglages page shows.
async function status() {
  const specs = await require('./system').getSpecs().catch(() => ({}));
  const ram = Math.round(specs.ramGB || 0);
  const out = [];
  for (const b of Object.values(B)) {
    const [bin, run] = await Promise.all([b.find().catch(() => null), b.running()]);
    let why = '';
    if (b.id === 'strata') why = ram && ram < 24 ? `Avec ${ram} Go de RAM, les modèles Strata seront lents.` : '';
    out.push({ id: b.id, name: b.name, beta: !!b.beta, internal: !!b.internal, installed: !!bin, running: run, on: !!cfg()[b.id], why, models: b.id === 'strata' ? [await b.lionPick().catch(() => null), ...STRATA_MODELS].filter(Boolean) : undefined, pick: b.id === 'strata' ? cfg().strataModel || null : undefined });
  }
  return out;
}

// Models of the engines that are switched on and running, as « other models » keys (o:name, s:name).
async function models() {
  const out = [];
  for (const b of Object.values(B)) {
    if (!b.always && (!cfg()[b.id] || !(await b.running()))) continue;
    try { for (const m of await b.models()) out.push({ key: b.prefix + m.id, name: m.name, source: b.name + (b.beta ? ' (bêta)' : ''), sizeGB: m.sizeGB, nativeCtx: m.ctx, untested: true, ext: { engine: b.id, model: m.id } }); }
    catch (e) { console.warn(b.id, e.message); }
  }
  return out;
}

// The endpoint llm.complete() talks to for an external model.
async function endpoint(ext) {
  const b = B[ext.engine]; if (!b) throw new Error('Moteur inconnu');
  if (b.ensure) { await b.ensure(ext.model); return { base: `http://127.0.0.1:${await relay()}/${b.port_()}/v1`, model: require('path').basename(ext.model) }; }
  if (!(await b.running())) { if (ext.pick) await b.launch(ext.pick, (l) => self.ui('engines', { id: b.id, line: l })); else await b.start(); for (let i = 0; i < 60 && !(await b.running()); i++) await new Promise((r) => setTimeout(r, 1000)); }
  if (!(await b.running())) throw new Error(`${b.name} ne répond pas.`);
  let model = ext.model;
  if (!model && b.models) model = ((await b.models().catch(() => []))[0] || {}).id;
  return { base: `http://127.0.0.1:${await relay()}/${b.port_ ? b.port_() : b.port}/v1`, model };
}

module.exports = { B, status, models, endpoint, relay, STRATA_MODELS };
