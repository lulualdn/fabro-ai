// Banc d'essai : envoie scripts/eval/tasks.json (injecté par eval-run.sh dans window.__TASKS) au modèle choisi,
// une conversation par tâche, et journalise réponse, mode, vitesse, durée, outils, relecture design.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const say = (m) => fabro.tauri.core.invoke('ui_shot', { name: 'log:' + m }).catch(() => {});
  const out = async (id, obj) => { const s = JSON.stringify(obj); for (let i = 0; i < s.length; i += 900) await say(`R|${id}|${i}|${s.slice(i, i + 900).replace(/\n/g, '\\n')}`); await say(`E|${id}`); };
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms) => { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(1500); } };
  const T = window.__TASKS || []; const MODEL = window.__MODEL || 'chat'; const ONLY = window.__ONLY || [];
  await wait(2500); document.querySelectorAll('.scrim').forEach((x) => x.remove());
  for (const t of T) {
    if (ONLY.length && !ONLY.includes(t.id)) continue;
    const t0 = Date.now();
    try {
      const r = await fabro.invoke('chat:send', { text: t.prompt, model: MODEL, mode: t.mode });
      const cid = r && (r.convId || r.id);
      if (r && (r.refusal || r.kept === false)) throw new Error('refus : ' + JSON.stringify(r).slice(0, 300));
      await until(async () => { const c = await fabro.invoke('conv:get', cid).catch(() => null); return c && !c.running && c.messages.length >= 2 && c.messages[c.messages.length - 1].role === 'assistant' && (c.messages[c.messages.length - 1].debug); }, 1800000);
      const c = await fabro.invoke('conv:get', cid); const a = c.messages[c.messages.length - 1];
      const arts = [];
      for (const x of a.artifacts || []) { const art = await fabro.invoke('art:get', x.id).catch(() => null); if (art) { const v = art.versions[art.versions.length - 1]; arts.push({ kind: x.kind, title: x.title, source: (v.source || '').slice(0, 6000) }); } }
      const d = a.debug || {};
      await out(t.id, { id: t.id, mode: t.mode, prompt: t.prompt, secs: Math.round((Date.now() - t0) / 1000), tokS: a.tokS, answer: a.content, error: a.error, arts, agent: a.agent ? { plan: a.agent.plan, notebook: (a.agent.notebook || []).slice(0, 20), sources: a.agent.sources } : null, review: d.review, design: d.design, search: d.search, calls: (d.calls || []).map((k) => ({ role: k.role, chars: (k.out || '').length, out: String(k.out || '').slice(0, 400) })) });
    } catch (e) { await out(t.id, { id: t.id, error: 'banc : ' + e.message, secs: Math.round((Date.now() - t0) / 1000) }); }
  }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
