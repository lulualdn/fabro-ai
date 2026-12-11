// Fabro 0.5 — the « harness » around the chat: extensions (skills, mods, themes, MCP servers), automatic tasks,
// the local API server (Rust front, see src-tauri/src/api.rs) and the AI API given to artifacts.
// Everything lives in the account's data folder (paths.dataDir()), one JSON file per kind.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const paths = require('./paths');
const store = require('./store');
const engine = require('./engine');
const llm = require('./agent/llm');

let app = null; // { send, presetOf, withCfg, localFor, PRESETS, generateOnce }
const H = (ch, fn) => self.ipc.handle(ch, (_e, ...a) => fn(...a));
const dir = (k) => { const d = path.join(paths.dataDir(), k); fs.mkdirSync(d, { recursive: true }); return d; };
const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJ = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 1)); };
const idOf = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || crypto.randomUUID().slice(0, 8);
const reg = (k) => path.join(dir(k), 'index.json');

// ─────────────────────────────── Skills ───────────────────────────────
// A skill = a SKILL.md (front matter name/description + instructions), format shared with Claude Code.
function front(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const l of m[1].split(/\r?\n/)) { const kv = /^([\w-]+)\s*:\s*(.*)$/.exec(l); if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim(); }
  return { meta, body: m[2] };
}
function skillsList() {
  const idx = readJ(reg('skills'), {});
  return Object.values(idx).map((s) => ({ ...s, icon: 'book' }));
}
function skillImport({ name, text }) {
  const { meta, body } = front(String(text || ''));
  if (!body.trim()) throw new Error('Fichier vide.');
  const nm = meta.name || String(name || 'skill').replace(/\.md$/i, '').replace(/^SKILL$/i, 'skill');
  const id = idOf(nm);
  fs.writeFileSync(path.join(dir('skills'), id + '.md'), text);
  const idx = readJ(reg('skills'), {});
  idx[id] = { id, name: nm, desc: meta.description || body.trim().split('\n')[0].slice(0, 140), source: 'importé', enabled: true, at: Date.now() };
  writeJ(reg('skills'), idx);
  return { message: `Skill « ${nm} » ajouté.` };
}
// Skills whose name is written in the request (or /name), or whose description words match strongly.
function skillsFor(request) {
  const l = skillsList().filter((s) => s.enabled !== false); if (!l.length) return null;
  const q = String(request).toLowerCase();
  const words = (s) => s.toLowerCase().split(/[^a-zà-ÿ0-9]+/).filter((w) => w.length > 4);
  const hits = l.filter((s) => q.includes('/' + s.id) || q.includes(s.name.toLowerCase()) || words(s.desc || '').filter((w) => q.includes(w)).length >= 2).slice(0, 2);
  const cat = 'Skills disponibles (l\'utilisateur peut écrire /nom) : ' + l.map((s) => `/${s.id} — ${s.desc}`).join(' ; ');
  const bodies = hits.map((s) => { try { return `## Skill « ${s.name} »\n` + front(fs.readFileSync(path.join(dir('skills'), s.id + '.md'), 'utf8')).body.slice(0, 6000); } catch { return ''; } }).filter(Boolean);
  return { text: cat + (bodies.length ? '\n\nSuis ces instructions pour cette demande :\n' + bodies.join('\n\n') : ''), names: hits.map((s) => s.name) };
}

// ─────────────────────────────── Mods & themes ───────────────────────────────
// Mod = { name, description, css?, js? } (JSON) or a .css file. Theme = { name, colors: {token: value} } or .css.
// They are applied by the UI (ui/mods.js); disabled ones are never injected.
function modsList(kind) { return Object.values(readJ(reg(kind), {})); }
function modImport(kind, { name, text }) {
  let o;
  const t = String(text || '');
  if (/\.css$/i.test(name)) o = { name: name.replace(/\.css$/i, ''), css: t };
  else if (/\.js$/i.test(name)) o = { name: name.replace(/\.js$/i, ''), js: t };
  else { try { o = JSON.parse(t); } catch { throw new Error('Format inconnu : .json, .css ou .js.'); } }
  if (kind === 'themes') {
    if (o.colors && !Array.isArray(o.colors)) o.css = `.win{${Object.entries(o.colors).map(([k, v]) => `--${k.replace(/^--/, '')}:${v}`).join(';')}}`;
    if (!o.css) throw new Error('Ce thème ne contient ni couleurs ni CSS.');
    const sw = [...String(o.css).matchAll(/#[0-9a-f]{6}\b/gi)].map((m) => m[0]);
    o.swatch = [sw[0] || '#ffffff', sw[1] || '#eeeeee', sw[2] || '#bf5b30'];
  }
  const id = idOf(o.name || name);
  const idx = readJ(reg(kind), {});
  idx[id] = { id, name: o.name || name, desc: o.description || '', source: 'importé', enabled: kind === 'themes', css: o.css || '', js: o.js || '', swatch: o.swatch, at: Date.now() };
  writeJ(reg(kind), idx);
  return { message: kind === 'themes' ? `Thème « ${idx[id].name} » ajouté. Choisis-le dans la galerie.` : `Mod « ${idx[id].name} » ajouté. Active-le pour qu'il fasse effet.` };
}

// ─────────────────────────────── MCP servers ───────────────────────────────
// Config only + a live check (initialize, tools/list) over stdio or HTTP. Tools are offered to Agent modes.
const mcpCache = new Map(); // id → { tools, at }
function mcpList() { return Object.values(readJ(reg('mcp'), {})).map(({ auth, ...s }) => ({ ...s, connected: !!auth, tools: (mcpCache.get(s.id) || {}).tools?.length ?? s.toolsCount ?? 0 })); }
function mcpAdd(cfg) {
  const idx = readJ(reg('mcp'), {});
  const add = (name, c) => {
    const id = idOf(name);
    idx[id] = { id, name, type: c.url ? 'http' : 'stdio', command: c.command || '', args: c.args || [], env: c.env || {}, url: c.url || '', headers: c.headers || {}, enabled: false, status: '' };
    return id;
  };
  let n = 0;
  const j = typeof cfg === 'string' ? JSON.parse(cfg) : cfg;
  const servers = j.mcpServers || j.servers || (j.command || j.url ? { [j.name || 'serveur']: j } : null);
  if (!servers) throw new Error('Aucun serveur MCP dans ce fichier (clé mcpServers attendue).');
  for (const [name, c] of Object.entries(servers)) { add(name, c); n++; }
  writeJ(reg('mcp'), idx);
  return { message: `${n} serveur${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''}. Active-le pour le tester.` };
}
async function rpcStdio(s, calls) {
  const p = await self.host.call('proc.spawn', { cmd: s.command, args: s.args, env: s.env });
  let buf = '', id = 0; const out = [];
  const ask = async (method, params, notify) => {
    const msg = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++id, method, params };
    await self.host.call('proc.write', { id: p.id, data: JSON.stringify(msg) + '\n' });
    if (notify) return null;
    const until = Date.now() + 20000;
    while (Date.now() < until) {
      const r = await self.host.call('proc.read', { id: p.id, waitMs: 2000 });
      buf += r.out;
      let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { const j = JSON.parse(line); if (j.id === id) return j.error ? Promise.reject(new Error(j.error.message)) : j.result; } catch {} }
      if (r.exited) throw new Error('Le serveur s\'est arrêté : ' + (r.err || '').slice(0, 200));
    }
    throw new Error('Le serveur ne répond pas.');
  };
  try {
    await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Fabro', version: '0.5' } });
    await ask('notifications/initialized', {}, true);
    for (const [m, prm] of calls) out.push(await ask(m, prm));
    return out;
  } finally { self.host.call('proc.kill', { id: p.id }).catch(() => {}); }
}
async function rpcHttp(s, calls) {
  let sid = null, id = 0; const out = [];
  const cat = require('./mcp-catalog');
  let auth = await cat.authHeaders(s);
  const ask = async (method, params, notify, again) => {
    const r = await self.host.call('http.request', { url: s.url, method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(sid ? { 'Mcp-Session-Id': sid } : {}), ...s.headers, ...auth },
      body: JSON.stringify(notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++id, method, params }), timeoutMs: 30000 });
    if (r.status === 401) {
      if (s.auth && s.auth.kind === 'oauth' && !again) { auth = await cat.authHeaders(s, true); return ask(method, params, notify, true); }
      throw new Error(s.auth ? 'Connexion refusée : reconnecte-toi.' : 'Connexion requise : clique « Se connecter ».');
    }
    if (r.status >= 400 && !notify) throw new Error(`HTTP ${r.status} : ${String(r.body || '').slice(0, 160)}`);
    sid = sid || (r.headers && (r.headers['mcp-session-id'] || r.headers['Mcp-Session-Id'])) || null;
    if (notify) return null;
    const txt = String(r.body || ''); const line = txt.includes('data:') ? txt.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).pop() : txt;
    const j = JSON.parse(line); if (j.error) throw new Error(j.error.message); return j.result;
  };
  await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Fabro', version: '0.5' } });
  await ask('notifications/initialized', {}, true);
  for (const [m, prm] of calls) out.push(await ask(m, prm));
  return out;
}
const rpc = (s, calls) => (s.type === 'http' ? rpcHttp(s, calls) : rpcStdio(s, calls));
async function mcpCheck(id) {
  const idx = readJ(reg('mcp'), {}); const s = idx[id]; if (!s) return;
  try { const [r] = await rpc(s, [['tools/list', {}]]); mcpCache.set(id, { tools: r.tools || [], at: Date.now() }); s.status = 'ok'; s.toolsCount = (r.tools || []).length; s.error = ''; }
  catch (e) { s.status = 'error'; s.error = e.message; }
  writeJ(reg('mcp'), idx);
}
// For Agent modes: the tools of enabled servers, and a way to call one.
async function mcpTools() {
  const l = Object.values(readJ(reg('mcp'), {})).filter((s) => s.enabled);
  for (const s of l) if (!mcpCache.has(s.id)) await mcpCheck(s.id);
  return l.flatMap((s) => ((mcpCache.get(s.id) || {}).tools || []).map((t) => ({ name: `${s.id}.${t.name}`, description: t.description || '', schema: t.inputSchema || {} })));
}
async function mcpCall(full, args) {
  const [sid, ...rest] = String(full).split('.'); const s = readJ(reg('mcp'), {})[sid];
  if (!s || !s.enabled) throw new Error('Serveur MCP inconnu ou désactivé : ' + sid);
  const [r] = await rpc(s, [['tools/call', { name: rest.join('.'), arguments: args || {} }]]);
  return (r.content || []).map((c) => c.text || (c.type === 'image' ? '[image]' : JSON.stringify(c))).join('\n').slice(0, 20000);
}

// ─────────────────────────────── generic toggles ───────────────────────────────
function toggle(kind, id, on) {
  if (kind === 'tasks') { const l = readJ(path.join(dir('tasks'), 'tasks.json'), []); const t = l.find((x) => x.id === id); if (t) { t.enabled = on; t.next = nextRun(t); } writeJ(path.join(dir('tasks'), 'tasks.json'), l); return true; }
  const idx = readJ(reg(kind), {}); if (!idx[id]) return false; idx[id].enabled = on; writeJ(reg(kind), idx);
  if (kind === 'mcp' && on) mcpCheck(id).catch(() => {});
  return true;
}
function remove(kind, id) {
  if (kind === 'tasks') { writeJ(path.join(dir('tasks'), 'tasks.json'), readJ(path.join(dir('tasks'), 'tasks.json'), []).filter((t) => t.id !== id)); return true; }
  const idx = readJ(reg(kind), {}); delete idx[id]; writeJ(reg(kind), idx);
  if (kind === 'skills') try { fs.unlinkSync(path.join(dir('skills'), id + '.md')); } catch {}
  return true;
}

// ─────────────────────────────── Automatic tasks ───────────────────────────────
// { id, name, prompt, mode, model, every: day|week|min|once, at 'HH:MM' | ISO date, days ['1'..'0'], n, notify, enabled, next, last }
const TF = () => path.join(dir('tasks'), 'tasks.json');
function nextRun(t, from = Date.now()) {
  if (t.enabled === false) return null;
  if (t.every === 'min') return from + Math.max(15, +t.n || 60) * 60e3;
  if (t.every === 'once') { const d = new Date(t.date ? `${t.date}T${t.at}` : from); if (!t.date) { const [h, m] = String(t.at || '08:00').split(':').map(Number); d.setHours(h, m, 0, 0); if (+d <= from) d.setDate(d.getDate() + 1); } return t.last ? null : +d; }
  const [h, m] = String(t.at || '08:00').split(':').map(Number);
  const d = new Date(from); d.setSeconds(0, 0); d.setHours(h, m);
  for (let i = 0; i < 8; i++) {
    if (+d > from && (t.every !== 'week' || (t.days || []).includes(String(d.getDay())))) return +d;
    d.setDate(d.getDate() + 1); d.setHours(h, m);
  }
  return null;
}
const fmtNext = (ms) => { if (!ms) return '—'; const d = new Date(ms), t = new Date(); const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - t.setHours(0, 0, 0, 0)) / 864e5); return (days === 0 ? 'aujourd\'hui ' : days === 1 ? 'demain ' : d.toLocaleDateString('fr-FR', { weekday: 'long' }) + ' ') + hm; };
function tasksList() { return readJ(TF(), []).map((t) => ({ ...t, next: fmtNext(t.nextAt), last: t.lastAt ? new Date(t.lastAt).toLocaleString('fr-FR') : null })); }
function taskSave(t) {
  const l = readJ(TF(), []);
  const o = { enabled: true, ...t, id: t.id || crypto.randomUUID().slice(0, 8) }; delete o.next; delete o.last;
  o.nextAt = nextRun(o);
  const i = l.findIndex((x) => x.id === o.id); if (i >= 0) l[i] = o; else l.push(o);
  writeJ(TF(), l); return o;
}
const runningTasks = new Set();
async function taskRun(id) {
  const l = readJ(TF(), []); const t = l.find((x) => x.id === id); if (!t || runningTasks.has(id)) return { ok: false };
  runningTasks.add(id);
  t.lastAt = Date.now(); t.nextAt = nextRun(t); writeJ(TF(), l);
  try {
    const r = await app.send({ text: t.prompt, model: t.model || app.PRESETS.default, mode: t.mode || 'basic', taskId: t.id, title: t.name });
    if (r.refusal || r.needsInstall) throw new Error(r.refusal ? r.refusal.message : 'Modèle à installer');
    if (t.notify !== false) app.onDone(r.convId, () => self.ui('notify', { title: t.name, body: 'Tâche terminée. Le résultat est dans tes chats.', convId: r.convId }));
    return { ok: true, convId: r.convId, message: 'Tâche lancée.' };
  } catch (e) { self.ui('notify', { title: t.name, body: 'La tâche a échoué : ' + e.message }); return { ok: false, message: e.message }; }
  finally { runningTasks.delete(id); }
}
let ticking = false;
function tick() {
  if (ticking) return; ticking = true;
  try {
    const s = store.getSettings().tasks || {};
    const now = Date.now(), l = readJ(TF(), []);
    const due = l.filter((t) => t.enabled !== false && t.nextAt && t.nextAt <= now);
    const max = Math.max(1, +s.maxParallel || 1);
    for (const t of due.slice(0, Math.max(0, max - runningTasks.size))) {
      // Missed by more than 10 min (computer off): run only if « rattraper » is on, else just reschedule.
      if (now - t.nextAt > 10 * 60e3 && !s.catchUp) { t.nextAt = nextRun(t); writeJ(TF(), l); continue; }
      taskRun(t.id);
    }
  } catch (e) { console.warn('tasks', e.message); } finally { ticking = false; }
}

// ─────────────────────────────── Local API server ───────────────────────────────
const apiId = (p) => 'fabro-' + p.key;
async function served() {
  const a = store.getSettings().api || {};
  const others = (await app.otherModels().catch(() => [])).filter((m) => !m.ext).map((m) => ({ ...m, apiId: 'local-' + idOf(m.name) }));
  return [...app.PRESETS.models.map((m) => ({ ...m, apiId: apiId(m) })), ...others].filter((m) => (a.models || {})[m.key] ?? (m.key !== 'lion' && !String(m.key).startsWith('x:')));
}
async function apiCfg() {
  const s = store.getSettings(); const a = s.api || {};
  const sv = await served();
  return { port: +a.port || 11435, key: (a.key || {}).on === false ? '' : ensureKey(), cors: a.cors || '*', lan: !!a.lan,
    models: sv.map((m) => ({ id: m.apiId, name: m.name })), default: (sv.find((m) => m.key === app.PRESETS.default) || sv[0] || {}).apiId || '' };
}
function ensureKey() {
  const s = store.getSettings(); const a = s.api || {};
  if (a.key && a.key.value) return a.key.value;
  const v = 'fabro-' + crypto.randomBytes(16).toString('hex');
  store.setSettings({ api: { ...a, key: { on: true, ...(a.key || {}), value: v } } });
  return v;
}
let polling = false;
async function apiPoll() {
  if (polling) return; polling = true;
  try {
    for (;;) {
      const r = await self.host.call('api.wait', {});
      for (const id of r.need || []) {
        const p = (await served()).find((m) => m.apiId === id);
        try {
          if (!p) throw new Error('modèle inconnu');
          const preset = app.withCfg(await app.presetOf(p.key)); const local = await app.localFor(preset);
          if (!local) throw new Error('modèle pas installé');
          const s = store.getSettings();
          const inst = await engine.ensure(local, { ctx: (s.ctxByModel || {})[p.key] || preset.ctx, ...(preset.engineOpts || {}) });
          await self.host.call('api.route', { model: id, port: inst.port });
        } catch (e) { await self.host.call('api.route', { model: id, error: e.message }); }
      }
      if (!r.running) break;
    }
  } finally { polling = false; }
}
async function apiStart() { const st = await self.host.call('api.start', await apiCfg()); apiPoll(); return st; }
async function apiStop() { return self.host.call('api.stop', {}); }

// ─────────────────────────────── AI for artifacts ───────────────────────────────
// window.fabro.ai.chat(messages) in an artifact → UI → here. Rate-limited per artifact.
const calls = new Map();
async function artifactChat({ artifact, messages, onTok }) {
  const s = store.getSettings(); const c = s.artifactsAI || {};
  if (c.on === false) throw new Error('L\'IA est désactivée pour les artefacts (Réglages › IA dans les artefacts).');
  const now = Date.now(); const l = (calls.get(artifact) || []).filter((t) => now - t < 60e3);
  if (l.length >= (+c.perMin || 20)) throw new Error('Trop d\'appels : attends une minute.');
  l.push(now); calls.set(artifact, l);
  const preset = app.withCfg(await app.presetOf(c.model || app.PRESETS.default)); const local = await app.localFor(preset);
  if (!local) throw new Error(`${preset.name} n'est pas installé.`);
  const inst = await engine.ensure(local, { ctx: (s.ctxByModel || {})[preset.key] || preset.ctx, ...(preset.engineOpts || {}) });
  engine.acquire(inst);
  try {
    const msgs = (Array.isArray(messages) ? messages : [{ role: 'user', content: String(messages) }]).slice(-40).map((m) => ({ role: m.role === 'assistant' || m.role === 'system' ? m.role : 'user', content: String(m.content).slice(0, 20000) }));
    const r = await llm.complete(inst.port, { messages: msgs, temperature: preset.temperature, maxTokens: +c.maxTokens || 1024, onTok });
    return { text: r.text };
  } finally { engine.release(inst); }
}

function init(ctx) {
  app = ctx;
  H('skills:list', () => skillsList());
  H('mods:list', () => modsList('mods'));
  H('themes:list', () => modsList('themes').map((t) => ({ ...t, colors: t.swatch || ['#fff', '#eee', '#bf5b30'] })));
  H('mcp:list', () => mcpList());
  require('./mcp-catalog').init(module.exports);
  H('ext:import', (kind, file) => (kind === 'skills' ? skillImport(file) : kind === 'mcp' ? mcpAdd(file.text) : modImport(kind, file)));
  H('ext:mcp-add', (cfg) => mcpAdd(cfg));
  H('ext:mcp-check', async (id) => { await mcpCheck(id); return mcpList().find((s) => s.id === id); });
  for (const k of ['skills', 'mods', 'themes', 'mcp', 'tasks']) { H(k + ':toggle', (id, on) => toggle(k, id, on)); H(k + ':remove', (id) => remove(k, id)); }
  H('mods:active', () => ({ mods: modsList('mods').filter((m) => m.enabled), themes: modsList('themes') }));
  H('tasks:list', () => tasksList());
  H('tasks:save', (t) => taskSave(t));
  H('tasks:run', (id) => { taskRun(id); return { message: 'Tâche lancée. Le résultat arrivera dans tes chats.' }; });
  H('api:status', () => self.host.call('api.status', {}));
  H('api:start', () => apiStart());
  H('api:models', async () => (await served()).map((m) => ({ key: m.key, id: m.apiId, name: m.name })));
  H('api:stop', () => apiStop());
  H('api:newKey', () => { const a = store.getSettings().api || {}; store.setSettings({ api: { ...a, key: { ...(a.key || {}), value: '' } } }); const v = ensureKey(); return { key: v }; });
  H('api:key', () => ensureKey());
  H('ai:chat', (o) => artifactChat(o));
  H('ai:stream', (o, _x) => artifactChat({ ...o, onTok: (t) => self.ui('ai', { id: o.id, tok: t }) }));
  const db = require('./store/db');
  H('art:list', () => db.listArtifacts());
  H('art:get', (id) => db.getArtifact(id));
  H('art:delete', (id) => db.deleteArtifact(id));
  H('art:import', ({ name, text }) => db.saveArtifact({ id: crypto.randomUUID(), type: 'html', title: (/<title>([^<]+)/i.exec(text) || [])[1] || String(name).replace(/\.html?$/i, ''), versions: [{ content: String(text), at: Date.now(), by: 'user', plain: true }] }));
  H('ext:skill-url', async (url) => {
    const u = String(url).replace(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\//, 'https://raw.githubusercontent.com/$1/$2/');
    const r = await self.host.call('http.request', { url: u, timeoutMs: 20000 });
    if (r.status !== 200) throw new Error('Adresse injoignable (' + r.status + ').');
    return skillImport({ name: u.split('/').pop(), text: r.body });
  });
  setInterval(tick, 30e3); setTimeout(tick, 5000);
  try { if ((store.getSettings().api || {}).auto) apiStart().catch(() => {}); } catch {}
}

const mcpIndex = () => readJ(reg('mcp'), {});
const mcpSave = (idx) => writeJ(reg('mcp'), idx);
module.exports = { init, skillsFor, mcpTools, mcpCall, nextRun, front, mcpIndex, mcpSave, mcpCheck };
