// Boucle Écho: the same model plays short roles in turn, each with a fresh context (the request, the work
// notebook and its own instructions): Planificateur → Exécutant (one step at a time, with tools) → Critique
// (checks against the success criteria; sends back to the Exécutant if needed) → Rédacteur (final answer).
// The state is a plain object saved after every phase (checkpoint): a run resumes where it stopped.
const { complete, parseJson } = require('./llm');
const web = require('./web');

const MODES = {
  basic: { label: 'Agent Basic', maxSteps: 3, acts: 4, results: 20, reads: 2, rounds: 1, minSources: 1, maxSecs: 180 },
  ultra: { label: 'Agent Ultra', maxSteps: 8, acts: 7, results: 20, reads: 5, rounds: 3, minSources: 2, maxSecs: 1800 },
};

const today = () => new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const domain = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n) + '…' : String(s));

function newState(request, mode) {
  return { v: 1, mode, request, phase: 'plan', plan: [], criteria: [], role: '', step: 0, round: 0, notebook: [], sources: [], debug: [], started: Date.now() };
}
function notebookText(st, max) {
  const s = st.notebook.map((n) => `- [${n.kind}${n.step != null ? ' · étape ' + (n.step + 1) : ''}] ${n.text}`).join('\n');
  return s.length > max ? '…' + s.slice(-max) : s || '(vide)';
}
function addSource(st, url, title) {
  let i = st.sources.findIndex((x) => x.url === url);
  if (i < 0) { st.sources.push({ url, title: clip(title || domain(url), 120) }); i = st.sources.length - 1; }
  return i + 1;
}

// ── Code checks (what the critic cannot be trusted with) ─────────────────────
function codeChecks(st, cfg) {
  const issues = [];
  const searched = st.notebook.some((n) => n.kind === 'recherche');
  const read = st.notebook.filter((n) => n.kind === 'lecture').length;
  const domains = new Set(st.sources.filter((s) => s.read).map((s) => domain(s.url)));
  if (searched && !read) issues.push('Aucune page lue en entier : lis au moins une source clé.');
  if (searched && read && domains.size < cfg.minSources) issues.push(`Il faut au moins ${cfg.minSources} sources différentes lues en entier (${domains.size} pour l'instant).`);
  if (!st.notebook.some((n) => n.kind === 'note')) issues.push('Le carnet ne contient aucune note de résultat.');
  return issues;
}

async function run({ port, preset, mode, request, history = [], state, signal, emit, ctxTokens = 8192, memory = '', tools = [], callTool = null }) {
  const toolLine = tools.length ? `\n{"action":"outil","nom":"…","args":{…}} : utilise un outil externe. Outils : ${tools.slice(0, 40).map((t) => `${t.name} (${String(t.description).slice(0, 90)}; args ${JSON.stringify(t.schema.properties ? Object.keys(t.schema.properties) : [])})`).join(' ; ')}` : '';
  const cfg = { ...(MODES[mode] || MODES.basic) };
  { // Réglages › Agent
    const a = (require('../store').getSettings().agent) || {}, m = a[mode] || {}, n = (v) => (v === null || v === undefined || v === '' ? null : +v);
    if (n(m.steps)) cfg.maxSteps = n(m.steps);
    if (mode === 'basic' && n(m.secs)) cfg.maxSecs = n(m.secs);
    if (mode === 'ultra' && n(m.mins)) cfg.maxSecs = n(m.mins) * 60;
    if (mode === 'ultra' && n(m.sources)) cfg.minSources = n(m.sources);
    if (n(a.reads)) cfg.reads = n(a.reads);
    if (mode === 'basic' && n(a.rounds)) cfg.rounds = n(a.rounds);
    const c = n(((require('../store').getSettings().search) || {}).count); if (c) cfg.results = c;
  }
  const st = state || newState(request, mode);
  const budget = Math.max(3000, Math.min(24000, ctxTokens * 2)); // characters of notebook / page we can afford
  const save = () => emit({ agent: st });
  const say = (phase, detail) => { st.phase = phase; st.detail = detail || ''; save(); };
  const call = async (role, system, user, o = {}) => {
    if (signal.aborted) throw Object.assign(new Error('stop'), { name: 'AbortError' });
    const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
    const r = await complete(port, { messages, temperature: o.temp ?? 0.3, reasoning: preset.reasoning ? 'low' : undefined, maxTokens: o.max || 700, signal, onTok: o.onTok, json: !!o.json });
    st.debug.push({ role, at: Date.now(), promptChars: system.length + user.length, promptTokens: r.promptTokens, tokens: r.tokens, secs: +r.secs.toFixed(1), out: clip(r.text, 1200) });
    return r;
  };
  const ctxLine = `Date : ${today()}.`;
  const memLine = memory ? '\n\n' + memory : '';
  const hist = history.slice(-4).map((m) => `${m.role === 'user' ? 'Utilisateur' : 'Fabro'} : ${clip(m.content, 600)}`).join('\n');
  const deadline = st.started + cfg.maxSecs * 1000;

  // 1. Planificateur
  if (st.phase === 'plan') {
    say('plan');
    const r = await call('planificateur',
      `Tu es le Planificateur. ${ctxLine}\nDécoupe la demande en ${cfg.maxSteps === 3 ? '1 à 3' : '2 à ' + cfg.maxSteps} étapes concrètes (chercher, lire, comparer, calculer…) et écris les critères de réussite de la réponse finale.\nIndique aussi le rôle à prendre pour répondre (analyste, prof, juriste, développeur…).\nRéponds seulement en JSON : {"etapes":["…"],"criteres":["…"],"role":"…"}`,
      `${hist ? 'Conversation récente :\n' + hist + '\n\n' : ''}Demande : ${request}${memLine}`, { json: true, max: 500 });
    const j = parseJson(r.text) || {};
    st.plan = (Array.isArray(j.etapes) ? j.etapes : [request]).map(String).filter(Boolean).slice(0, cfg.maxSteps).map((title) => ({ title: clip(title, 160), status: 'pending' }));
    if (!st.plan.length) st.plan = [{ title: clip(request, 160), status: 'pending' }];
    st.criteria = (Array.isArray(j.criteres) ? j.criteres : []).map(String).slice(0, 6);
    st.role = clip(String(j.role || ''), 40);
    st.phase = 'exec'; save();
  }

  // 2. Exécutant ⇄ 3. Critique
  while (st.phase === 'exec' || st.phase === 'critic') {
    if (st.phase === 'exec') {
      while (st.step < st.plan.length) {
        const step = st.plan[st.step];
        step.status = 'in_progress'; say('exec', step.title);
        let last = '', reads = 0;
        for (let a = 0; a < cfg.acts; a++) {
          if (Date.now() > deadline) break;
          const r = await call('exécutant',
            `Tu es l'Exécutant. ${ctxLine}\nTu fais UNE étape du plan avec des outils, puis tu notes ce que tu as trouvé.\nActions possibles (une seule par réponse, en JSON) :\n{"action":"chercher","requete":"…"} : recherche web (${cfg.results} résultats)\n{"action":"lire","url":"…"} : lit une page entière\n{"action":"noter","texte":"…","sources":[1,2]} : ajoute au carnet un fait utile, avec les numéros de sources\n{"action":"fini"} : l'étape est faite${toolLine}\nNe réponds pas à la demande toi-même. Après une recherche, les meilleures pages sont lues en entier pour toi : note les faits qu'elles contiennent (pas ceux des extraits). Note chaque fait une seule fois.`,
            `Demande : ${request}\n\nPlan :\n${st.plan.map((p, i) => `${i + 1}. ${p.title}${i === st.step ? '  ← étape en cours' : ''}`).join('\n')}\n\nCarnet :\n${notebookText(st, budget / 3)}\n\nSources connues :\n${st.sources.map((s, i) => `[${i + 1}] ${s.title} — ${s.url}`).join('\n').slice(0, 3000) || '(aucune)'}\n\n${last ? 'Résultat de ta dernière action :\n' + last : ''}`,
            { json: true, max: 400 });
          const j = parseJson(r.text) || {};
          const act = String(j.action || '').toLowerCase();
          emit({ tool: { step: st.step, action: act, arg: j.requete || j.url || clip(j.texte || '', 80) } });
          if (act === 'chercher' && j.requete) {
            try {
              const s = await web.search(String(j.requete), { count: cfg.results });
              s.results.forEach((x) => addSource(st, x.url, x.title));
              st.notebook.push({ kind: 'recherche', step: st.step, text: `« ${clip(j.requete, 120)} » → ${s.results.length} résultats (${s.engine})` });
              last = s.results.map((x) => `[${addSource(st, x.url, x.title)}] ${x.title} — ${x.url}\n${clip(x.snippet, 160)}`).join('\n').slice(0, budget / 4);
              // Key pages are always read in full by the code (small models answer from snippets otherwise).
              const seen = new Set(st.sources.filter((x) => x.read).map((x) => domain(x.url)));
              const pick = [];
              for (const x of s.results) {
                if (pick.length >= Math.min(2, cfg.reads - reads)) break;
                if (/\.pdf($|\?)|youtube\.com|youtu\.be|facebook\.com|instagram\.com|tiktok\.com|x\.com|twitter\.com/i.test(x.url) || seen.has(domain(x.url))) continue;
                seen.add(domain(x.url)); pick.push(x);
              }
              const pages = await Promise.all(pick.map((x) => web.read(x.url, Math.round(budget / 4)).catch(() => null)));
              for (const p of pages.filter(Boolean)) {
                const k = addSource(st, p.url, p.title); st.sources[k - 1].read = true; reads++;
                st.notebook.push({ kind: 'lecture', step: st.step, text: `[${k}] ${clip(p.title, 100)}` });
                last += `\n\n--- Page [${k}] lue en entier : ${p.title}\n${p.text}`;
              }
              emit({ tool: { step: st.step, action: 'lire', arg: pages.filter(Boolean).length + ' pages' } });
            } catch (e) { last = 'La recherche a échoué : ' + e.message; }
          } else if (act === 'lire' && j.url) {
            if (reads >= cfg.reads) { last = 'Assez de pages lues pour cette étape : note ce que tu as trouvé.'; continue; }
            try {
              const p = await web.read(String(j.url), budget / 2);
              const n = addSource(st, p.url, p.title); st.sources[n - 1].read = true; reads++;
              st.notebook.push({ kind: 'lecture', step: st.step, text: `[${n}] ${clip(p.title, 100)}` });
              last = `Page [${n}] ${p.title}\n${p.text}`;
            } catch (e) { last = `Impossible de lire ${j.url} : ${e.message}`; }
          } else if (act === 'noter' && j.texte) {
            if (st.notebook.some((n) => n.kind === 'note' && n.text.startsWith(clip(j.texte, 800)))) { last = 'Déjà noté. Passe à la suite ou réponds {"action":"fini"}.'; continue; }
            const refs = (Array.isArray(j.sources) ? j.sources : []).map((x) => +x).filter((x) => x >= 1 && x <= st.sources.length);
            st.notebook.push({ kind: 'note', step: st.step, text: clip(j.texte, 800) + (refs.length ? ' ' + refs.map((x) => `[${x}]`).join('') : ''), refs });
            last = 'Noté.'; save();
          } else if (act === 'outil' && j.nom && callTool) {
            try { const out = await callTool(String(j.nom), j.args || {}); st.notebook.push({ kind: 'lecture', step: st.step, text: `Outil ${clip(j.nom, 60)}` }); last = `Résultat de ${j.nom} :\n${clip(out, budget / 2)}`; }
            catch (e) { last = `L'outil ${j.nom} a échoué : ${e.message}`; }
          } else if (act === 'fini' || !act) break;
          else last = 'Action inconnue. Utilise chercher, lire, noter' + (tools.length ? ', outil' : '') + ' ou fini.';
        }
        step.status = 'done'; st.step++; save();
      }
      st.phase = 'critic';
    }
    // 3. Critique: the checklist of the mode + what the code can verify
    say('critic');
    const issues = codeChecks(st, cfg);
    let ok = !issues.length, missing = [...issues];
    if (ok || st.round < cfg.rounds) {
      const r = await call('critique',
        `Tu es le Critique. Relis le carnet de travail contre les critères de réussite. Cherche ce qui manque, ce qui se contredit, ce qui n'a pas de source.\nRéponds seulement en JSON : {"ok":true|false,"manque":["…"]}`,
        `Demande : ${request}\n\nCritères :\n${st.criteria.map((c) => '- ' + c).join('\n') || '- Répondre à la demande, de façon exacte et complète'}\n\nCarnet :\n${notebookText(st, budget / 2)}`, { json: true, max: 300 });
      const j = parseJson(r.text) || {};
      if (j.ok === false) { ok = false; missing.push(...(Array.isArray(j.manque) ? j.manque.map(String) : [])); }
    }
    st.critique = { ok, missing: missing.slice(0, 5), round: st.round };
    if (!ok && st.round < cfg.rounds && Date.now() < deadline) {
      st.round++;
      st.plan.push({ title: clip('Compléter : ' + missing.slice(0, 3).join(' ; '), 200), status: 'pending', fix: true });
      st.phase = 'exec'; save();
      continue;
    }
    st.phase = 'write';
  }

  // 4. Rédacteur
  if (st.phase === 'write') {
    say('write');
    const used = st.sources.map((s, i) => ({ ...s, n: i + 1 })).filter((s) => s.read || st.notebook.some((n) => (n.refs || []).includes(s.n)));
    const r = await call('rédacteur',
      `Tu es le Rédacteur de Fabro${st.role ? ', dans le rôle : ' + st.role : ''}. ${ctxLine}\nÉcris la réponse finale à l'utilisateur, dans sa langue, à partir du carnet seulement.\nCite les sources avec leur numéro entre crochets, comme [2]. N'invente ni fait ni source.${mode === 'ultra' ? ' Chaque affirmation importante doit être sourcée, idéalement par 2 sources.' : ''}\nSi le carnet ne suffit pas, dis clairement ce qui manque.\nUtilise le Markdown (titres courts, listes) quand ça aide. Ne recopie pas la liste des sources : elle est ajoutée après ta réponse. Ne parle pas du carnet ni de ton travail : donne la réponse.`,
      `Demande : ${request}${memLine}\n\nCritères :\n${st.criteria.map((c) => '- ' + c).join('\n')}\n\nCarnet :\n${notebookText(st, budget)}\n\nSources :\n${used.map((s) => `[${s.n}] ${s.title} — ${s.url}`).join('\n') || '(aucune)'}`,
      { temp: preset.temperature ?? 0.6, max: mode === 'ultra' ? 3000 : 1500, onTok: (t) => emit({ tok: t }) });
    const cited = new Set([...r.text.matchAll(/\[(\d+)\]/g)].map((m) => +m[1]));
    const list = used.filter((s) => cited.has(s.n));
    st.answer = r.text + (list.length ? `\n\n**Sources**\n${list.map((s) => `${s.n}. [${s.title}](${s.url})`).join('\n')}` : '');
    if (list.length) emit({ tok: st.answer.slice(r.text.length) });
    st.tokS = r.tokS; st.phase = 'done'; st.ended = Date.now(); save();
  }
  return st;
}

module.exports = { run, MODES, newState, codeChecks };
