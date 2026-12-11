// Fabro — connecteurs : des sources que l'IA peut utiliser en mode Agent, sans installer de serveur MCP.
// Chaque connecteur expose quelques outils (nom « id.outil ») à la boucle Écho, comme les serveurs MCP.
// Les jetons sont chiffrés avec la clé du compte (acct.protect) ; rien ne part sans un appel d'outil de l'IA.
const fs = require('fs');
const path = require('path');
const paths = require('./paths');

const H = (ch, fn) => self.ipc.handle(ch, (_e, ...a) => fn(...a));
const file = () => path.join(paths.dataDir(), 'connectors.json');
const readAll = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } };
const writeAll = (v) => { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(v, null, 1)); };
const protect = async (t) => (t ? self.host.call('acct.protect', { text: String(t) }) : '');
const reveal = async (v) => { try { return v ? await self.host.call('acct.reveal', { value: v }) : ''; } catch { return ''; } };
const UA = 'Fabro';

async function http(url, { method = 'GET', headers = {}, body, maxBytes = 2 << 20 } = {}) {
  const r = await self.host.call('http.request', { url, method, headers: { 'User-Agent': UA, ...headers }, body: body == null ? undefined : typeof body === 'string' ? body : JSON.stringify(body), timeoutMs: 20000, maxBytes });
  if (r.status >= 400) throw new Error(`HTTP ${r.status} : ${String(r.body || '').slice(0, 200)}`);
  return r.body || '';
}
const json = async (url, o) => JSON.parse(await http(url, o));
const cut = (s, n = 6000) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + `\n… (${s.length - n} caractères coupés)` : s; };
const strip = (h) => String(h).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

// ─────────────────────────── dossiers contrôlés ───────────────────────────
async function controlled() { const p = await self.host.call('places.get', {}); return (p.grants || []).filter((g) => g.controlled); }
async function inside(p, write) {
  const n = path.resolve(String(p || ''));
  const g = (await controlled()).find((x) => n === path.resolve(x.path) || n.startsWith(path.resolve(x.path) + path.sep));
  if (!g) throw new Error('Ce chemin n\'est pas dans un dossier contrôlé. Dossiers : ' + (await controlled()).map((x) => x.path).join(', '));
  if (write && !g.write) throw new Error('Ce dossier est en lecture seule (Réglages › Emplacements).');
  return n;
}
const TEXT = /\.(txt|md|markdown|csv|tsv|json|ya?ml|xml|html?|css|js|mjs|ts|tsx|jsx|py|rs|go|java|c|h|cpp|hpp|cs|php|rb|sh|bat|ps1|ini|toml|cfg|log|sql|tex|srt|vtt)$/i;
function walk(dir, q, out, depth = 0) {
  if (out.length >= 60 || depth > 6) return;
  let l = []; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of l) {
    if (out.length >= 60) return; if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, q, out, depth + 1);
    else if (e.name.toLowerCase().includes(q)) out.push(p);
    else if (TEXT.test(e.name)) { try { const st = fs.statSync(p); if (st.size < 400000 && fs.readFileSync(p, 'utf8').toLowerCase().includes(q)) out.push(p); } catch {} }
  }
}

// ─────────────────────────── calendrier (.ics) ───────────────────────────
function icsEvents(txt, days) {
  const now = Date.now(); const end = now + days * 864e5; const out = [];
  const un = String(txt).replace(/\r?\n[ \t]/g, '');
  for (const b of un.split('BEGIN:VEVENT').slice(1)) {
    const g = (k) => { const m = b.match(new RegExp('^' + k + '(?:;[^:]*)?:(.*)$', 'm')); return m ? m[1].trim() : ''; };
    const d = g('DTSTART'); const m = d.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/); if (!m) continue;
    const t = m[4] ? (m[7] ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) : new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime()) : new Date(+m[1], m[2] - 1, +m[3]).getTime();
    if (t < now - 864e5 || t > end) continue;
    out.push({ t, quand: new Date(t).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: m[4] ? '2-digit' : undefined, minute: m[4] ? '2-digit' : undefined }), titre: g('SUMMARY').replace(/\\,/g, ','), lieu: g('LOCATION').replace(/\\,/g, ',') });
  }
  return out.sort((a, b) => a.t - b.t).slice(0, 50).map(({ t, ...e }) => e);
}

// ─────────────────────────── RSS / Atom ───────────────────────────
function feedItems(xml, n = 10) {
  const items = String(xml).match(/<(item|entry)[\s>][\s\S]*?<\/\1>/g) || [];
  return items.slice(0, n).map((it) => {
    const g = (k) => strip((it.match(new RegExp(`<${k}[^>]*>([\\s\\S]*?)</${k}>`)) || [])[1] || '');
    const link = (it.match(/<link[^>]*href="([^"]+)"/) || [])[1] || g('link');
    return { titre: g('title'), lien: link, date: g('pubDate') || g('updated') || g('published'), resume: g('description').slice(0, 300) || g('summary').slice(0, 300) };
  });
}

// ─────────────────────────── catalogue ───────────────────────────
// field: [key, label, { secret, ph, list }]. Tools: { name, description, schema, run(args, cfg) }.
const P = (props, req = []) => ({ type: 'object', properties: props, required: req });
const CATALOG = [
  { id: 'fichiers', name: 'Dossiers contrôlés', desc: 'Lire, chercher et écrire dans les dossiers que tu as autorisés.', icon: 'folder', builtin: true, fields: [],
    tools: [
      { name: 'lister', description: 'liste un dossier contrôlé (sans argument : les dossiers autorisés)', schema: P({ dossier: { type: 'string' } }),
        async run(a) {
          if (!a.dossier) return (await controlled()).map((g) => `${g.path}${g.write ? ' (modification permise)' : ' (lecture)'}`).join('\n') || 'Aucun dossier contrôlé.';
          const d = await inside(a.dossier); return fs.readdirSync(d, { withFileTypes: true }).slice(0, 200).map((e) => (e.isDirectory() ? e.name + '/' : e.name)).join('\n');
        } },
      { name: 'lire', description: 'lit un fichier texte d\'un dossier contrôlé', schema: P({ chemin: { type: 'string' } }, ['chemin']),
        async run(a) { const f = await inside(a.chemin); if (fs.statSync(f).size > 2e6) throw new Error('Fichier trop gros (2 Mo max).'); return cut(fs.readFileSync(f, 'utf8'), 20000); } },
      { name: 'chercher', description: 'cherche des fichiers par nom ou contenu dans les dossiers contrôlés', schema: P({ texte: { type: 'string' } }, ['texte']),
        async run(a) { const out = []; const q = String(a.texte || '').toLowerCase(); if (!q) return ''; for (const g of await controlled()) walk(g.path, q, out); return out.join('\n') || 'Rien trouvé.'; } },
      { name: 'ecrire', description: 'écrit (ou remplace) un fichier texte dans un dossier contrôlé où la modification est permise', schema: P({ chemin: { type: 'string' }, contenu: { type: 'string' } }, ['chemin', 'contenu']),
        async run(a) { const f = await inside(a.chemin, true); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, String(a.contenu ?? '')); return `Écrit : ${f} (${String(a.contenu ?? '').length} caractères)`; } },
    ] },
  { id: 'agenda', name: 'Agenda (.ics)', desc: 'Les événements d\'un agenda Google, Outlook ou iCloud par son adresse iCal privée.', icon: 'calendar',
    fields: [['url', 'Adresse iCal (.ics)', { secret: true, ph: 'https://calendar.google.com/…/basic.ics' }]],
    tools: [{ name: 'evenements', description: 'événements des prochains jours', schema: P({ jours: { type: 'number' } }),
      async run(a, c) { const l = icsEvents(await http(c.url.replace(/^webcal:/, 'https:'), { maxBytes: 8 << 20 }), Math.min(90, Math.max(1, +a.jours || 7))); return l.length ? l.map((e) => `${e.quand} — ${e.titre}${e.lieu ? ' (' + e.lieu + ')' : ''}`).join('\n') : 'Aucun événement.'; } }] },
  { id: 'rss', name: 'Flux RSS', desc: 'Les derniers articles de tes sites et blogs préférés.', icon: 'rss',
    fields: [['feeds', 'Adresses des flux (une par ligne)', { list: true, ph: 'https://exemple.fr/feed.xml' }]],
    tools: [{ name: 'lire', description: 'derniers articles des flux (option : flux = un mot de son adresse)', schema: P({ flux: { type: 'string' } }),
      async run(a, c) {
        const l = String(c.feeds || '').split(/\s+/).filter((u) => /^https?:/.test(u)).filter((u) => !a.flux || u.includes(a.flux)).slice(0, 8);
        const parts = await Promise.all(l.map(async (u) => { try { return `## ${u}\n` + feedItems(await http(u)).map((i) => `- ${i.titre} (${i.lien}) ${i.date}\n  ${i.resume}`).join('\n'); } catch (e) { return `## ${u}\nErreur : ${e.message}`; } }));
        return cut(parts.join('\n\n'), 12000) || 'Aucun flux.';
      } }] },
  { id: 'github', name: 'GitHub', desc: 'Dépôts, tickets et fichiers. Jeton facultatif (obligatoire pour les dépôts privés).', icon: 'code',
    fields: [['token', 'Jeton d\'accès (facultatif)', { secret: true, opt: true, ph: 'github_pat_…' }]],
    tools: [
      { name: 'chercher', description: 'cherche des dépôts', schema: P({ texte: { type: 'string' } }, ['texte']),
        async run(a, c) { const j = await json(`https://api.github.com/search/repositories?per_page=10&q=${encodeURIComponent(a.texte)}`, gh(c)); return j.items.map((r) => `${r.full_name} ★${r.stargazers_count} — ${r.description || ''} (${r.html_url})`).join('\n'); } },
      { name: 'tickets', description: 'tickets ouverts d\'un dépôt owner/nom', schema: P({ depot: { type: 'string' } }, ['depot']),
        async run(a, c) { const j = await json(`https://api.github.com/repos/${a.depot}/issues?state=open&per_page=20`, gh(c)); return j.map((i) => `#${i.number} ${i.title}${i.pull_request ? ' (PR)' : ''} — ${i.user && i.user.login}`).join('\n') || 'Aucun ticket ouvert.'; } },
      { name: 'fichier', description: 'lit un fichier d\'un dépôt', schema: P({ depot: { type: 'string' }, chemin: { type: 'string' } }, ['depot', 'chemin']),
        async run(a, c) { const j = await json(`https://api.github.com/repos/${a.depot}/contents/${String(a.chemin).replace(/^\//, '')}`, gh(c)); if (Array.isArray(j)) return j.map((f) => f.path + (f.type === 'dir' ? '/' : '')).join('\n'); return cut(atob(String(j.content || '').replace(/\s/g, '')), 20000); } },
    ] },
  { id: 'notion', name: 'Notion', desc: 'Chercher et lire tes pages. Crée une intégration interne sur notion.so/my-integrations et partage-lui tes pages.', icon: 'book',
    fields: [['token', 'Jeton d\'intégration', { secret: true, ph: 'ntn_…' }]],
    tools: [
      { name: 'chercher', description: 'cherche des pages Notion', schema: P({ texte: { type: 'string' } }, ['texte']),
        async run(a, c) { const j = await json('https://api.notion.com/v1/search', { method: 'POST', headers: nt(c), body: { query: a.texte, page_size: 10 } }); return j.results.map((p) => `${p.id} — ${notionTitle(p)} (${p.url})`).join('\n') || 'Rien trouvé.'; } },
      { name: 'lire', description: 'lit le texte d\'une page Notion par son id', schema: P({ id: { type: 'string' } }, ['id']),
        async run(a, c) { const j = await json(`https://api.notion.com/v1/blocks/${a.id}/children?page_size=100`, { headers: nt(c) }); return cut(j.results.map((b) => ((b[b.type] && b[b.type].rich_text) || []).map((t) => t.plain_text).join('')).filter(Boolean).join('\n'), 20000); } },
    ] },
  { id: 'api', name: 'API web', desc: 'Une API à toi (domotique, outil maison…) : Fabro l\'appelle avec l\'adresse et l\'en-tête que tu donnes.', icon: 'server',
    fields: [['base', 'Adresse de base', { ph: 'http://192.168.1.10:8123/api' }], ['auth', 'En-tête Authorization (facultatif)', { secret: true, opt: true, ph: 'Bearer …' }], ['notes', 'Ce que fait cette API (pour l\'IA)', { opt: true, ph: 'GET /states : état des capteurs' }]],
    tools: [{ name: 'appeler', description: 'appelle l\'API web de l\'utilisateur (méthode, chemin, corps JSON)', schema: P({ methode: { type: 'string' }, chemin: { type: 'string' }, corps: { type: 'object' } }, ['chemin']),
      async run(a, c) { const m = String(a.methode || 'GET').toUpperCase(); if (!/^(GET|POST|PUT|PATCH|DELETE)$/.test(m)) throw new Error('Méthode inconnue'); return cut(await http(c.base.replace(/\/$/, '') + '/' + String(a.chemin).replace(/^\//, ''), { method: m, headers: { 'Content-Type': 'application/json', ...(c.auth ? { Authorization: c.auth } : {}) }, body: a.corps }), 12000); } }] },
];
const gh = (c) => ({ headers: { Accept: 'application/vnd.github+json', ...(c.token ? { Authorization: 'Bearer ' + c.token } : {}) } });
const nt = (c) => ({ Authorization: 'Bearer ' + c.token, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json' });
const notionTitle = (p) => { const t = Object.values(p.properties || {}).find((x) => x.type === 'title'); return t ? t.title.map((x) => x.plain_text).join('') : p.object; };

// ─────────────────────────── état ───────────────────────────
function list() {
  const all = readAll();
  return CATALOG.map((c) => { const s = all[c.id] || {}; return { id: c.id, name: c.name, desc: c.desc, icon: c.icon, builtin: !!c.builtin,
    enabled: c.builtin ? s.enabled !== false : !!s.enabled, configured: c.fields.every(([k, , o = {}]) => o.opt || !!s[k]),
    fields: c.fields.map(([k, label, o = {}]) => ({ key: k, label, secret: !!o.secret, list: !!o.list, ph: o.ph || '', value: o.secret ? '' : s[k] || '', set: !!s[k] })),
    tools: c.tools.map((t) => t.name) }; });
}
async function save(id, patch) {
  const c = CATALOG.find((x) => x.id === id); if (!c) throw new Error('Connecteur inconnu');
  const all = readAll(); const s = all[id] || {};
  for (const [k, , o = {}] of c.fields) if (patch[k] != null) s[k] = o.secret ? await protect(String(patch[k]).trim()) : String(patch[k]).trim();
  if (patch.enabled != null) s.enabled = !!patch.enabled;
  all[id] = s; writeAll(all); return list().find((x) => x.id === id);
}
async function cfgOf(c) { const s = readAll()[c.id] || {}; const o = {}; for (const [k, , f = {}] of c.fields) o[k] = f.secret ? await reveal(s[k]) : s[k] || ''; return o; }

// For the Echo loop: tools of the enabled connectors, then a call.
function tools() {
  const on = list().filter((c) => c.enabled && c.configured);
  return on.flatMap((c) => { const def = CATALOG.find((x) => x.id === c.id); const notes = (readAll()[c.id] || {}).notes;
    return def.tools.map((t) => ({ name: `${c.id}.${t.name}`, description: t.description + (notes ? ` — ${String(notes).slice(0, 200)}` : ''), schema: t.schema })); });
}
const has = (full) => tools().some((t) => t.name === full);
async function call(full, args) {
  const [id, name] = String(full).split('.'); const c = CATALOG.find((x) => x.id === id); const t = c && c.tools.find((x) => x.name === name);
  if (!t || !has(full)) throw new Error('Connecteur désactivé : ' + full);
  return String(await t.run(args || {}, await cfgOf(c)));
}
async function test(id) {
  const c = CATALOG.find((x) => x.id === id); if (!c) throw new Error('Connecteur inconnu');
  const cfg = await cfgOf(c); const t = c.tools[0];
  const args = { fichiers: {}, agenda: { jours: 7 }, rss: {}, github: { texte: 'fabro' }, notion: { texte: '' }, api: { chemin: '' } }[id] || {};
  return String(await t.run(args, cfg)).slice(0, 600);
}

function init() {
  H('connectors:list', list);
  H('connectors:save', save);
  H('connectors:test', async (id) => { try { return { ok: true, text: await test(id) }; } catch (e) { return { ok: false, text: e.message }; } });
}
module.exports = { init, tools, call, has, list, icsEvents, feedItems };
