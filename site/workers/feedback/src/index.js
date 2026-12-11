// POST /v1/feedback { rating, comment, model, version, at, conversation? } → D1. Nothing else is stored
// (no IP, no headers). Size-limited; a conversation is only present when the user clicked « Avis + conversation ».
const MAX = 256 * 1024;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method !== 'POST' || url.pathname !== '/v1/feedback') return json({ error: 'not found' }, 404);
    const len = +(req.headers.get('content-length') || 0);
    if (len > MAX) return json({ error: 'too large' }, 413);
    let b; try { const t = await req.text(); if (t.length > MAX) return json({ error: 'too large' }, 413); b = JSON.parse(t); } catch { return json({ error: 'bad json' }, 400); }
    const rating = [-1, 0, 1].includes(b.rating) ? b.rating : 0;
    const s = (v, n) => (v == null ? null : String(v).slice(0, n));
    await env.DB.prepare('INSERT INTO feedback (at, rating, comment, model, version, conversation) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(Date.now(), rating, s(b.comment, 4000), s(b.model, 80), s(b.version, 20), b.conversation ? JSON.stringify(b.conversation).slice(0, MAX) : null).run();
    return json({ ok: true });
  },
};
