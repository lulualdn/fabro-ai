// Compte Fabro en ligne (fabro.ufstudios.eu/api/account). Sert à publier des artefacts et, plus tard, à Fabro
// Anywhere. Les chats ne passent jamais par ici.
//   POST {op:'signup', email, password, name} → { token, user }
//   POST {op:'login', email, password}        → { token, user }
//   POST {op:'logout'}           (Bearer)     → { ok }
//   POST {op:'delete', password} (Bearer)     → { ok } (compte, sessions et publications supprimés)
//   GET                          (Bearer)     → { user }
// Mots de passe : scrypt salé. Sessions : seul le SHA-256 du jeton est gardé. Limite d'essais par adresse IP.
import { getStore } from '@netlify/blobs';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { userOf } from '../auth.mjs';

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
const sha = (s) => createHash('sha256').update(s).digest('hex');
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
const pub = (u) => ({ id: u.id, email: u.email, name: u.name, created: u.created });

const hash = (pw, salt) => scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
async function session(store, u) {
  const token = randomBytes(32).toString('base64url');
  await store.setJSON('t/' + sha(token), { user: u.id, at: Date.now() });
  return { token, user: pub(u) };
}

export default async (req, context) => {
  const store = getStore({ name: 'accounts', consistency: 'strong' });
  if (req.method === 'GET') { const u = await userOf(req); return u ? json({ user: pub(u) }) : json({ error: 'unauthorized' }, 401); }
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let b; try { const t = await req.text(); if (t.length > 4000) return json({ error: 'too large' }, 413); b = JSON.parse(t); } catch { return json({ error: 'bad request' }, 400); }

  // a few attempts per IP and hour
  const who = sha(`acct|${context.ip || ''}`).slice(0, 24); const hour = Math.floor(Date.now() / 3600000);
  if (b.op === 'signup' || b.op === 'login' || b.op === 'delete') {
    const n = Number(await store.get(`rl/${who}/${hour}`)) || 0;
    if (n >= 20) return json({ error: 'Trop d\'essais. Réessaie dans une heure.' }, 429);
    await store.set(`rl/${who}/${hour}`, String(n + 1));
  }
  const email = String(b.email || '').trim().toLowerCase();
  const pw = String(b.password || '');
  const key = (e) => 'e/' + sha(e);

  if (b.op === 'signup') {
    if (!EMAIL.test(email)) return json({ error: 'Adresse e-mail invalide.' }, 400);
    if (pw.length < 8 || pw.length > 200) return json({ error: 'Mot de passe : 8 caractères minimum.' }, 400);
    if (await store.get(key(email))) return json({ error: 'Un compte existe déjà avec cette adresse.' }, 409);
    const salt = randomBytes(16).toString('hex');
    const u = { id: randomBytes(9).toString('base64url'), email, name: String(b.name || email.split('@')[0]).trim().slice(0, 60), salt, hash: hash(pw, salt), created: Date.now() };
    await store.setJSON('u/' + u.id, u); await store.set(key(email), u.id);
    return json(await session(store, u));
  }
  if (b.op === 'login') {
    const id = await store.get(key(email)); const u = id && await store.get('u/' + id, { type: 'json' });
    const ok = u && timingSafeEqual(Buffer.from(hash(pw, u.salt), 'hex'), Buffer.from(u.hash, 'hex'));
    if (!ok) return json({ error: 'Adresse ou mot de passe incorrect.' }, 401);
    return json(await session(store, u));
  }
  const u = await userOf(req); if (!u) return json({ error: 'unauthorized' }, 401);
  if (b.op === 'logout') { await store.delete(u.tokenKey); return json({ ok: true }); }
  if (b.op === 'rename') { const n = String(b.name || '').trim().slice(0, 60); if (!n) return json({ error: 'Nom vide.' }, 400); const full = await store.get('u/' + u.id, { type: 'json' }); full.name = n; await store.setJSON('u/' + u.id, full); return json({ user: pub(full) }); }
  if (b.op === 'delete') {
    if (!timingSafeEqual(Buffer.from(hash(pw, u.salt), 'hex'), Buffer.from(u.hash, 'hex'))) return json({ error: 'Mot de passe incorrect.' }, 401);
    const shares = getStore({ name: 'shares', consistency: 'strong' });
    const { blobs } = await shares.list({ prefix: `o/${u.id}/` });
    for (const x of blobs) { await shares.delete('s/' + x.key.split('/').pop()); await shares.delete(x.key); }
    const { blobs: toks } = await store.list({ prefix: 't/' });
    for (const t of toks) { const v = await store.get(t.key, { type: 'json' }); if (v && v.user === u.id) await store.delete(t.key); }
    await store.delete('u/' + u.id); await store.delete(key(u.email));
    return json({ ok: true });
  }
  return json({ error: 'bad request' }, 400);
};

export const config = { path: '/api/account' };
