// Session check shared by the functions (not a function itself: outside functions/).
import { getStore } from '@netlify/blobs';
import { createHash } from 'node:crypto';

const sha = (s) => createHash('sha256').update(s).digest('hex');
export async function userOf(req) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,})$/.exec(req.headers.get('authorization') || ''); if (!m) return null;
  const store = getStore({ name: 'accounts', consistency: 'strong' });
  const t = await store.get('t/' + sha(m[1]), { type: 'json' }); if (!t) return null;
  const u = await store.get('u/' + t.user, { type: 'json' }); return u ? { ...u, tokenKey: 't/' + sha(m[1]) } : null;
}
