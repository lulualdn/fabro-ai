// Fabro — compte Fabro en ligne et partage par lien (fabro.ufstudios.eu, site/netlify/functions).
// Le compte est lié au compte local ouvert : son jeton est chiffré avec la clé du compte local (acct.protect).
// Ce qui part en ligne : seulement ce que l'utilisateur partage, au moment où il clique.
//   conversation → messages visibles (texte, sans fichiers joints ni chemins locaux), sources ;
//   artefact     → sa dernière version (compte Fabro obligatoire) ;
//   mod / thème  → son CSS / JS (compte Fabro obligatoire).
const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const db = require('./store/db');

const SITE = 'https://fabro.ufstudios.eu';
const H = (ch, fn) => self.ipc.handle(ch, (_e, ...a) => fn(...a));
const file = () => path.join(paths.dataDir(), 'cloud.json');
const load = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } };
const save = (v) => { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file() + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(file() + '.tmp', file()); };
const site = () => (self.FABRO_SITE || SITE);

async function req(p, { method = 'GET', body, token, headers = {} } = {}) {
  const r = await self.host.call('http.request', { url: site() + p, method, timeoutMs: 20000, maxBytes: 4 << 20,
    headers: { 'Content-Type': 'application/json', 'X-Fabro-Version': String(self.__fabroVersion || ''), ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
    body: body == null ? undefined : JSON.stringify(body) });
  let j = {}; try { j = JSON.parse(r.body || '{}'); } catch {}
  if (r.status >= 400) { const e = new Error(j.error || `Le serveur a répondu ${r.status}.`); e.status = r.status; throw e; }
  return j;
}
async function token() { const c = load(); if (!c.token) return ''; try { return await self.host.call('acct.reveal', { value: c.token }); } catch { return ''; } }

// ─────────────────────────── compte ───────────────────────────
function me() { const c = load(); return c.user ? { user: c.user, linkedAt: c.linkedAt } : { user: null }; }
async function signin(op, { email, password, name }) {
  const j = await req('/api/account', { method: 'POST', body: { op, email, password, name } });
  save({ ...load(), token: await self.host.call('acct.protect', { text: j.token }), user: j.user, linkedAt: Date.now() });
  return me();
}
async function refresh() {
  const t = await token(); if (!t) return me();
  try { const j = await req('/api/account', { token: t }); save({ ...load(), user: j.user }); }
  catch (e) { if (e.status === 401) save({ ...load(), token: '', user: null }); }
  return me();
}
async function signout() { const t = await token(); if (t) await req('/api/account', { method: 'POST', token: t, body: { op: 'logout' } }).catch(() => {}); save({ ...load(), token: '', user: null }); return me(); }
async function remove(password) { const t = await token(); await req('/api/account', { method: 'POST', token: t, body: { op: 'delete', password } }); save({ shares: [] }); return me(); }

// ─────────────────────────── partage ───────────────────────────
const HOME = (() => { try { return require('os').homedir(); } catch { return ''; } })();
const scrub = (s) => { let t = String(s || ''); if (HOME) t = t.split(HOME).join('~'); return t.replace(/[A-Za-z]:\\[^\s"'`)<>]+/g, '[fichier]').replace(/(^|\s)\/(home|Users)\/[^\s"'`)<>]+/g, '$1[fichier]'); };

function snapshotConv(id) {
  const c = db.getConversation(String(id)); if (!c) throw new Error('Conversation introuvable');
  if (c.ephemeral) throw new Error('Une conversation éphémère ne se partage pas.');
  const messages = (c.messages || []).filter((m) => m.content && !m.pending).slice(-200).map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user', content: scrub(String(m.content).slice(0, 60000)),
    model: m.role === 'assistant' ? String(m.modelName || m.model || '').slice(0, 80) : undefined,
    files: (m.files || []).map((f) => String(f.name || f || '').slice(0, 120)).filter(Boolean),
    sources: (m.sources || []).filter((x) => x && /^https?:/.test(x.url || '')).slice(0, 20).map((x) => ({ url: x.url, title: String(x.title || '').slice(0, 200) })),
  }));
  return { kind: 'conv', title: String(c.title || '').slice(0, 160), created: c.createdAt || Date.now(), messages };
}
function snapshotArtifact(id) {
  const a = db.getArtifact(String(id)); if (!a) throw new Error('Artefact introuvable');
  const v = (a.versions || [])[a.versions.length - 1] || {}; const content = String(v.content || '');
  if (content.length > 2e6) throw new Error('Artefact trop gros pour être publié (2 Mo max).');
  return { kind: 'artifact', title: String(a.title || '').slice(0, 160), type: String(a.type || 'html'), lang: '', content, created: Date.now() };
}
function snapshotMod(kind, id) {
  const idx = (() => { try { return JSON.parse(fs.readFileSync(path.join(paths.dataDir(), kind, 'index.json'), 'utf8')); } catch { return {}; } })();
  const m = idx[id]; if (!m) throw new Error('Introuvable');
  const pack = JSON.stringify({ fabroMod: 1, kind, name: m.name, description: m.desc || '', css: m.css || '', js: m.js || '' });
  // the site keeps it as an « artifact » of type mod: its page shows the code and an import link
  return { kind: 'artifact', title: String(m.name).slice(0, 160), type: kind === 'themes' ? 'fabro-theme' : 'fabro-mod', lang: 'json', content: pack, created: Date.now() };
}

async function share({ kind, id }) {
  const snap = kind === 'artifact' ? snapshotArtifact(id) : kind === 'mods' || kind === 'themes' ? snapshotMod(kind, id) : snapshotConv(id);
  const t = await token();
  if (snap.kind === 'artifact' && !t) { const e = new Error('Connecte-toi à ton compte Fabro pour publier (Réglages › Mon compte).'); e.code = 'NEED_ACCOUNT'; throw e; }
  const j = await req('/api/share', { method: 'POST', token: t, body: snap });
  const entry = { id: j.id, token: j.token, kind, ref: String(id), title: snap.title, at: Date.now(), url: `${site()}/s/${j.id}` };
  const c = load(); c.shares = [entry, ...(c.shares || []).filter((x) => !(x.kind === kind && x.ref === String(id)))].slice(0, 500); save(c);
  return { url: entry.url, id: entry.id };
}
async function unshare(id) {
  const c = load(); const e = (c.shares || []).find((x) => x.id === id); if (!e) return list();
  await req(`/api/share?id=${encodeURIComponent(id)}`, { method: 'DELETE', token: await token(), headers: { 'x-share-token': e.token } }).catch((err) => { if (err.status !== 404) throw err; });
  c.shares = c.shares.filter((x) => x.id !== id); save(c); return list();
}
const list = (kind, ref) => (load().shares || []).filter((x) => (!kind || x.kind === kind) && (!ref || x.ref === String(ref))).map(({ token: _t, ...x }) => x);

// Import a mod / theme from a share link (fabro.ufstudios.eu/s/<id>).
async function importLink(url) {
  const m = /\/s\/([A-Za-z0-9]{10})\b/.exec(String(url)); if (!m) throw new Error('Lien Fabro invalide.');
  const j = await req('/api/share?id=' + m[1]);
  let pack; try { pack = JSON.parse(j.content); } catch { throw new Error('Ce lien ne contient pas un mod.'); }
  if (!pack || pack.fabroMod !== 1) throw new Error('Ce lien ne contient pas un mod.');
  const kind = pack.kind === 'themes' ? 'themes' : 'mods';
  return { kind, file: { name: String(pack.name || 'mod') + '.json', text: JSON.stringify({ name: pack.name, description: pack.description, css: pack.css, js: pack.js }) } };
}

function init() {
  H('cloud:me', () => refresh());
  H('cloud:signin', (o) => signin('login', o || {}));
  H('cloud:signup', (o) => signin('signup', o || {}));
  H('cloud:signout', () => signout());
  H('cloud:delete', (pw) => remove(pw));
  H('share:create', (o) => share(o || {}));
  H('share:remove', (id) => unshare(String(id || '')));
  H('share:list', (kind, ref) => list(kind, ref));
  H('share:importLink', (url) => importLink(url));
}
module.exports = { init, me, token, _test: { scrub, snapshotConv } };
