// Fabro — catalogue de serveurs MCP prêts à l'emploi : un clic pour ajouter, puis « Se connecter » ouvre la page de
// connexion du service dans ton navigateur (OAuth 2.1 + PKCE, client inscrit automatiquement, retour sur 127.0.0.1).
// Les jetons sont chiffrés avec la clé du compte (acct.protect) et rafraîchis tout seuls.
const H = (ch, fn) => self.ipc.handle(ch, (_e, ...a) => fn(...a));
let hz = null; // harness (registre MCP)

// Vérifié le 11/12/2026 : chaque adresse répond (200 sans compte, 401 + métadonnées OAuth avec inscription automatique).
const CATALOG = [
  { id: 'huggingface', name: 'Hugging Face', url: 'https://huggingface.co/mcp', auth: 'none', cat: 'IA', d: 'Cherche des modèles, jeux de données, articles et Spaces.' },
  { id: 'context7', name: 'Context7', url: 'https://mcp.context7.com/mcp', auth: 'none', cat: 'Code', d: 'Documentation à jour des librairies de code.' },
  { id: 'deepwiki', name: 'DeepWiki', url: 'https://mcp.deepwiki.com/mcp', auth: 'none', cat: 'Code', d: 'Pose des questions sur n\'importe quel dépôt GitHub public.' },
  { id: 'exa', name: 'Exa', url: 'https://mcp.exa.ai/mcp', auth: 'none', cat: 'Recherche', d: 'Recherche web pensée pour les IA.' },
  { id: 'cloudflare-docs', name: 'Cloudflare Docs', url: 'https://docs.mcp.cloudflare.com/mcp', auth: 'none', cat: 'Code', d: 'Documentation Cloudflare (Workers, Pages, R2…).' },
  { id: 'notion', name: 'Notion', url: 'https://mcp.notion.com/mcp', auth: 'oauth', cat: 'Travail', d: 'Lit et écrit tes pages et bases Notion.' },
  { id: 'linear', name: 'Linear', url: 'https://mcp.linear.app/mcp', auth: 'oauth', cat: 'Travail', d: 'Tickets, projets et cycles Linear.' },
  { id: 'atlassian', name: 'Atlassian', url: 'https://mcp.atlassian.com/v1/mcp', auth: 'oauth', cat: 'Travail', d: 'Jira et Confluence.' },
  { id: 'monday', name: 'monday.com', url: 'https://mcp.monday.com/mcp', auth: 'oauth', cat: 'Travail', d: 'Tableaux et tâches monday.com.' },
  { id: 'intercom', name: 'Intercom', url: 'https://mcp.intercom.com/mcp', auth: 'oauth', cat: 'Travail', d: 'Conversations et contacts du support.' },
  { id: 'github', name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/', auth: 'token', cat: 'Code', d: 'Dépôts, tickets, pull requests.', tokenHelp: 'Crée un jeton sur github.com › Settings › Developer settings › Personal access tokens, puis colle-le ici.', tokenUrl: 'https://github.com/settings/personal-access-tokens/new' },
  { id: 'sentry', name: 'Sentry', url: 'https://mcp.sentry.dev/mcp', auth: 'oauth', cat: 'Code', d: 'Erreurs et performances de tes applis.' },
  { id: 'vercel', name: 'Vercel', url: 'https://mcp.vercel.com', auth: 'oauth', cat: 'Code', d: 'Projets, déploiements et journaux Vercel.' },
  { id: 'netlify', name: 'Netlify', url: 'https://netlify-mcp.netlify.app/mcp', auth: 'oauth', cat: 'Code', d: 'Sites, déploiements et formulaires Netlify.' },
  { id: 'supabase', name: 'Supabase', url: 'https://mcp.supabase.com/mcp', auth: 'oauth', cat: 'Code', d: 'Bases de données et projets Supabase.' },
  { id: 'stripe', name: 'Stripe', url: 'https://mcp.stripe.com', auth: 'oauth', cat: 'Paiement', d: 'Clients, paiements et factures Stripe.' },
  { id: 'paypal', name: 'PayPal', url: 'https://mcp.paypal.com/mcp', auth: 'oauth', cat: 'Paiement', d: 'Factures, commandes et litiges PayPal.' },
  { id: 'canva', name: 'Canva', url: 'https://mcp.canva.com/mcp', auth: 'oauth', cat: 'Design', d: 'Cherche et crée des designs Canva.' },
  { id: 'wix', name: 'Wix', url: 'https://mcp.wix.com/mcp', auth: 'oauth', cat: 'Design', d: 'Sites, pages et boutique Wix.' },
  { id: 'webflow', name: 'Webflow', url: 'https://mcp.webflow.com/mcp', auth: 'oauth', cat: 'Design', d: 'Sites, pages et CMS Webflow.' },
];

const PORT = 33418; // fixe : l'adresse de retour inscrite chez le service doit rester la même
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rnd = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const protect = (t) => (t ? self.host.call('acct.protect', { text: String(t) }) : '');
const reveal = async (v) => { try { return v ? await self.host.call('acct.reveal', { value: v }) : ''; } catch { return ''; } };

async function req(url, { method = 'GET', headers = {}, body, form } = {}) {
  const h = { Accept: 'application/json', 'User-Agent': 'Fabro', ...headers };
  let b = body;
  if (form) { h['Content-Type'] = 'application/x-www-form-urlencoded'; b = new URLSearchParams(Object.entries(form).filter(([, v]) => v != null && v !== '')).toString(); }
  else if (body && typeof body !== 'string') { h['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
  const r = await self.host.call('http.request', { url, method, headers: h, body: b, timeoutMs: 20000 });
  let j = null; try { j = JSON.parse(r.body || ''); } catch {}
  return { status: r.status, j, text: r.body || '' };
}

async function discover(url) {
  const u = new URL(url), p = u.pathname.replace(/\/$/, '');
  let prm = null;
  for (const c of [`${u.origin}/.well-known/oauth-protected-resource${p}`, `${u.origin}/.well-known/oauth-protected-resource`]) {
    const r = await req(c).catch(() => null); if (r && r.j && r.j.authorization_servers) { prm = r.j; break; }
  }
  const as = (prm && prm.authorization_servers[0]) || u.origin; const a = new URL(as), ap = a.pathname.replace(/\/$/, '');
  for (const c of [`${a.origin}/.well-known/oauth-authorization-server${ap}`, `${as.replace(/\/$/, '')}/.well-known/oauth-authorization-server`, `${a.origin}/.well-known/openid-configuration${ap}`, `${as.replace(/\/$/, '')}/.well-known/openid-configuration`]) {
    const r = await req(c).catch(() => null);
    if (r && r.j && r.j.authorization_endpoint && r.j.token_endpoint) return { meta: r.j, resource: (prm && prm.resource) || url, scopes: (prm && prm.scopes_supported) || [] };
  }
  throw new Error('Ce service ne publie pas de connexion OAuth.');
}

// Connexion complète. Renvoie l'objet auth à ranger dans le registre (jetons chiffrés).
async function login(entry, onStep = () => {}) {
  onStep('Recherche de la page de connexion…');
  const { meta, resource, scopes } = await discover(entry.url);
  const { port } = await self.host.call('oauth.listen', { port: PORT });
  const redirect = `http://127.0.0.1:${port}/callback`;
  let clientId = entry.auth && entry.auth.redirect === redirect ? entry.auth.clientId : '';
  if (!clientId) {
    if (!meta.registration_endpoint) throw new Error('Ce service n\'accepte pas l\'inscription automatique d\'une appli.');
    const r = await req(meta.registration_endpoint, { method: 'POST', body: { client_name: 'Fabro', redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', ...(scopes.length ? { scope: scopes.join(' ') } : {}) } });
    if (!r.j || !r.j.client_id) throw new Error(`Inscription refusée (${r.status}) : ${r.text.slice(0, 200)}`);
    clientId = r.j.client_id;
  }
  const verifier = rnd(48), state = rnd(16);
  const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state, resource });
  if (scopes.length) q.set('scope', scopes.join(' '));
  onStep('Connecte-toi dans ton navigateur, puis reviens ici.');
  await self.host.call('sys.openUrl', { url: `${meta.authorization_endpoint}${meta.authorization_endpoint.includes('?') ? '&' : '?'}${q}` });
  const back = await self.host.call('oauth.wait', { port, ms: 300000 });
  if (back.error) throw new Error('Connexion refusée : ' + (back.error_description || back.error));
  if (back.state !== state || !back.code) throw new Error('Réponse de connexion invalide.');
  onStep('Connexion…');
  const t = await req(meta.token_endpoint, { method: 'POST', form: { grant_type: 'authorization_code', code: back.code, redirect_uri: redirect, client_id: clientId, code_verifier: verifier, resource } });
  if (!t.j || !t.j.access_token) throw new Error(`Jeton refusé (${t.status}) : ${t.text.slice(0, 200)}`);
  return { kind: 'oauth', clientId, redirect, tokenEndpoint: meta.token_endpoint, resource, access: await protect(t.j.access_token), refresh: await protect(t.j.refresh_token || ''), exp: t.j.expires_in ? Date.now() + t.j.expires_in * 1000 : 0, at: Date.now() };
}

async function refresh(s) {
  const a = s.auth; const rt = await reveal(a.refresh); if (!rt) throw new Error('Connexion expirée : reconnecte-toi dans Réglages › Serveurs MCP.');
  const t = await req(a.tokenEndpoint, { method: 'POST', form: { grant_type: 'refresh_token', refresh_token: rt, client_id: a.clientId, resource: a.resource } });
  if (!t.j || !t.j.access_token) throw new Error('Connexion expirée : reconnecte-toi dans Réglages › Serveurs MCP.');
  a.access = await protect(t.j.access_token); if (t.j.refresh_token) a.refresh = await protect(t.j.refresh_token);
  a.exp = t.j.expires_in ? Date.now() + t.j.expires_in * 1000 : 0;
  const idx = hz.mcpIndex(); if (idx[s.id]) { idx[s.id].auth = a; hz.mcpSave(idx); }
}

// En-têtes d'un serveur au moment de l'appel (jeton rafraîchi s'il expire dans moins d'une minute).
async function authHeaders(s, force) {
  if (!s.auth) return {};
  if (s.auth.kind === 'token') return { Authorization: 'Bearer ' + await reveal(s.auth.access) };
  if (force || (s.auth.exp && s.auth.exp - Date.now() < 60000)) await refresh(s);
  return { Authorization: 'Bearer ' + await reveal(s.auth.access) };
}

function catalog() {
  const idx = hz.mcpIndex();
  return CATALOG.map((c) => { const s = idx[c.id]; return { ...c, added: !!s, enabled: !!(s && s.enabled), connected: c.auth === 'none' ? !!s : !!(s && s.auth), status: s ? s.status : '', error: s ? s.error : '' }; });
}
function add(id) {
  const c = CATALOG.find((x) => x.id === id); if (!c) throw new Error('Serveur inconnu.');
  const idx = hz.mcpIndex();
  idx[id] = { ...(idx[id] || {}), id, name: c.name, type: 'http', command: '', args: [], env: {}, url: c.url, headers: {}, enabled: c.auth === 'none', status: '', catalog: true };
  hz.mcpSave(idx);
  if (c.auth === 'none') hz.mcpCheck(id).catch(() => {});
  return idx[id];
}
let busy = null;
async function connect(id, token) {
  const c = CATALOG.find((x) => x.id === id); if (!c) throw new Error('Serveur inconnu.');
  if (!hz.mcpIndex()[id]) add(id);
  const emit = (m) => self.ui('mcp:login', { id, message: m });
  let auth;
  if (c.auth === 'token') { if (!token) throw new Error('Colle ton jeton.'); auth = { kind: 'token', access: await protect(token.trim()), at: Date.now() }; }
  else {
    if (busy) await self.host.call('oauth.cancel', { port: busy }).catch(() => {});
    busy = PORT;
    try { auth = await login(hz.mcpIndex()[id], emit); } finally { busy = null; }
  }
  const idx = hz.mcpIndex(); idx[id].auth = auth; idx[id].enabled = true; hz.mcpSave(idx);
  await hz.mcpCheck(id);
  const s = hz.mcpIndex()[id];
  return { ok: s.status === 'ok', message: s.status === 'ok' ? `${c.name} est connecté : ${s.toolsCount || 0} outils pour les modes Agent.` : `${c.name} : ${s.error || 'erreur'}` };
}
function logout(id) { const idx = hz.mcpIndex(); if (idx[id]) { delete idx[id].auth; idx[id].enabled = false; idx[id].status = ''; hz.mcpSave(idx); } return true; }

function init(harness) {
  hz = harness;
  H('mcp:catalog', () => catalog());
  H('mcp:catalog-add', (id) => add(id));
  H('mcp:connect', (id, token) => connect(id, token));
  H('mcp:logout', (id) => logout(id));
}
module.exports = { init, authHeaders, CATALOG };
