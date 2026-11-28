// Public suggestions for Fabro (dev.html). Anyone can post an idea, anonymously or under a name they choose, and
// vote for the ideas of others (once per idea). No account, no cookie: the server keeps a salted hash of the
// address (never the address itself) to limit spam and double votes.
// GET /api/suggest → { items } · POST { title, details, name } → { item } · POST { vote: id } → { id, votes }
// Moderation: DELETE /api/suggest?id=… with the header x-admin-key = SUGGEST_ADMIN (Netlify environment variable).
import { getStore } from '@netlify/blobs';
import { createHash, randomBytes } from 'node:crypto';

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const clean = (s, n) => String(s || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\s+\n/g, '\n').trim().slice(0, n);
const PER_DAY = 5;

export default async (req, context) => {
  const store = getStore({ name: 'suggestions', consistency: 'strong' });
  const list = (await store.get('list', { type: 'json' })) || [];
  const pub = (x) => ({ id: x.id, title: x.title, details: x.details, name: x.name, at: x.at, votes: x.votes || 0 });
  if (req.method === 'GET') return json({ items: list.filter((x) => !x.hidden).map(pub) });

  const salt = Netlify.env.get('VOTE_SALT') || (context.site && context.site.id) || 'fabro';
  const hash = (k) => createHash('sha256').update(`${salt}|${context.ip || ''}|${k}`).digest('hex').slice(0, 32);

  if (req.method === 'DELETE') {
    const key = Netlify.env.get('SUGGEST_ADMIN');
    if (!key || req.headers.get('x-admin-key') !== key) return json({ error: 'forbidden' }, 403);
    const id = new URL(req.url).searchParams.get('id');
    await store.setJSON('list', list.filter((x) => x.id !== id));
    return json({ ok: true });
  }
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let b = {}; try { b = await req.json(); } catch {}

  if (b.vote) {
    const it = list.find((x) => x.id === String(b.vote) && !x.hidden); if (!it) return json({ error: 'unknown idea' }, 400);
    const who = 'v/' + hash('vote|' + it.id);
    if (await store.get(who)) return json({ id: it.id, votes: it.votes || 0, again: true });
    await store.set(who, '1'); it.votes = (it.votes || 0) + 1; await store.setJSON('list', list);
    return json({ id: it.id, votes: it.votes });
  }

  if (b.website) return json({ ok: true }); // honeypot: bots fill every field
  const title = clean(b.title, 140), details = clean(b.details, 2000), name = clean(b.name, 40);
  if (title.length < 4) return json({ error: 'title' }, 400);
  if (/https?:\/\/\S+.*https?:\/\//is.test(title + ' ' + details)) return json({ error: 'links' }, 400); // link spam
  const dayKey = 'd/' + hash('day|' + new Date().toISOString().slice(0, 10));
  const n = Number(await store.get(dayKey)) || 0;
  if (n >= PER_DAY) return json({ error: 'limit' }, 429);
  await store.set(dayKey, String(n + 1));
  const item = { id: randomBytes(5).toString('hex'), title, details, name, at: new Date().toISOString(), votes: 0 };
  list.unshift(item); await store.setJSON('list', list.slice(0, 500));
  return json({ item: pub(item) });
};

export const config = { path: '/api/suggest' };
