// Agent Ultra, end to end: plan → executor (with sub-agents) → critic → writer, on a fixed little web (search and
// pages simulated, so the run does not depend on the Internet). Two ways:
//   node scripts/ultra-test.js                       simulated model (checks the loop, the sub-agents, the sources)
//   node scripts/ultra-test.js --url http://127.0.0.1:8080/v1   a real model (CI: llama-server on CPU, small model)
const assert = require('assert');
const path = require('path');
const Module = require('module');
global.self = global.self || {};

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg('url', '');
const OUT = arg('out', '');

// ── fixed web ──
const PAGES = {
  'https://fr.wikipedia.org/wiki/Lyon': { title: 'Lyon — Wikipédia', text: 'Lyon est une commune française, préfecture du Rhône. Au 1er janvier 2022, Lyon comptait 520 774 habitants (population municipale, Insee). Elle est la troisième commune de France par sa population.' },
  'https://www.insee.fr/fr/statistiques/lyon': { title: 'Insee — Populations légales 2022 : Lyon', text: 'Populations légales en vigueur au 1er janvier 2025 (millésime 2022). Lyon (69123) : population municipale 520 774.' },
  'https://fr.wikipedia.org/wiki/Marseille': { title: 'Marseille — Wikipédia', text: 'Marseille est la deuxième commune de France par sa population. Au 1er janvier 2022, elle comptait 877 215 habitants (population municipale, Insee).' },
  'https://www.insee.fr/fr/statistiques/marseille': { title: 'Insee — Populations légales 2022 : Marseille', text: 'Populations légales en vigueur au 1er janvier 2025 (millésime 2022). Marseille (13055) : population municipale 877 215.' },
};
const searched = [];
const webMock = {
  async search(q) {
    searched.push(q);
    const l = /marseille/i.test(q) && !/lyon/i.test(q) ? ['Marseille'] : /lyon/i.test(q) && !/marseille/i.test(q) ? ['Lyon'] : ['Lyon', 'Marseille'];
    const results = [];
    for (const c of l) for (const [url, p] of Object.entries(PAGES)) if (url.toLowerCase().includes(c.toLowerCase())) results.push({ title: p.title, url, snippet: p.text.slice(0, 120) });
    return { engine: 'test', results };
  },
  async read(url) { const p = PAGES[url]; if (!p) throw new Error('404'); return { url, title: p.title, text: p.text }; },
};
const storeMock = { getSettings: () => ({ agent: {}, search: {} }) };

// ── simulated model: answers like a small model following the instructions ──
const roles = [];
let execTurn = 0;
async function fakeComplete(port, { messages, onTok }) {
  const sys = messages[0].content, user = messages[1].content;
  let text;
  if (/^Tu es le Planificateur/.test(sys)) { roles.push('plan'); text = '{"etapes":["Trouver la population de Lyon et de Marseille","Comparer"],"criteres":["Deux chiffres sourcés","Année indiquée"],"role":"analyste"}'; }
  else if (/^Tu es l'Exécutant/.test(sys)) {
    roles.push('exec'); execTurn++;
    text = execTurn === 1 ? '{"action":"deleguer","taches":["Population de Lyon (Insee, dernière année)","Population de Marseille (Insee, dernière année)"]}' : '{"action":"fini"}';
  } else if (/^Tu es un sous-agent/.test(sys)) {
    roles.push('sub');
    const docs = [...user.matchAll(/--- Page \[(\d+)\] : ([^\n]+)\n([^\n]+)/g)];
    text = docs.map((d) => { const m = d[3].match(/(\d{3} \d{3}) habitants|population municipale (\d{3} \d{3})/); return m ? `${/Lyon/.test(d[2]) ? 'Lyon' : 'Marseille'} : ${m[1] || m[2]} habitants en 2022 [${d[1]}]` : ''; }).filter(Boolean).join('\n') || 'RIEN';
  } else if (/^Tu es le Critique/.test(sys)) { roles.push('critic'); text = '{"ok":true,"manque":[]}'; }
  else if (/^Tu es le Rédacteur/.test(sys)) {
    roles.push('write');
    const notes = [...user.matchAll(/(Lyon|Marseille) : ([\d ]+) habitants en 2022 (\[\d+\])/g)];
    text = 'En 2022 (Insee) : ' + notes.map((n) => `${n[1]} compte ${n[2]} habitants ${n[3]}`).join(', ') + '. Marseille est donc plus peuplée que Lyon.';
    if (onTok) onTok(text);
  } else text = '{}';
  return { text, tokens: 10, promptTokens: 100, secs: 0.01, tokS: null };
}

// ── load echo.js with the mocks ──
const llmPath = path.join(__dirname, '../web/core/agent/llm.js');
const realLlm = require(llmPath);
const orig = Module._load;
Module._load = function (req, parent, ...r) {
  if (parent && /web[\\/]core[\\/]agent/.test(parent.filename)) {
    if (req === './web') return webMock;
    if (req === '../store') return storeMock;
    if (req === './llm') return URL_ ? realLlm : { ...realLlm, complete: fakeComplete };
  }
  return orig.call(this, req, parent, ...r);
};
const echo = require('../web/core/agent/echo');

(async () => {
  const ac = new AbortController();
  const tools = [];
  const t0 = Date.now();
  const st = await echo.run({
    port: URL_ ? { base: URL_.replace(/\/$/, '') } : 0,
    preset: { temperature: 0.3 }, mode: 'ultra', ctxTokens: +arg('ctx', 8192),
    request: 'Quelle ville est la plus peuplée, Lyon ou Marseille ? Donne les chiffres Insee les plus récents.',
    signal: ac.signal, emit: (d) => { if (d.tool) tools.push(d.tool); },
  });
  const secs = Math.round((Date.now() - t0) / 1000);
  const answer = st.answer || '';
  const report = { secs, phase: st.phase, roles: [...new Set(st.debug.map((d) => d.role))], subs: st.subs || 0, searched, sources: st.sources.filter((s) => s.read).map((s) => s.url), notes: st.notebook.filter((n) => n.kind === 'note').map((n) => n.text), answer };
  if (OUT) require('fs').writeFileSync(OUT, JSON.stringify({ ...report, debug: st.debug }, null, 2));
  console.log(JSON.stringify(report, null, 2));
  assert.strictEqual(st.phase, 'done', 'loop not finished');
  assert.ok(st.sources.some((s) => s.read), 'no page read in full');
  assert.ok(/\[\d+\]/.test(answer), 'answer without cited source');
  if (!URL_) {
    assert.deepStrictEqual([...new Set(roles)], ['plan', 'exec', 'sub', 'critic', 'write']);
    assert.strictEqual(st.subs, 2, 'two sub-agents');
    assert.ok(/877 215/.test(answer) && /520 774/.test(answer), 'figures from the pages');
    assert.ok(new Set(st.sources.filter((s) => s.read).map((s) => new URL(s.url).hostname)).size >= 2, 'two domains read');
  } else {
    assert.ok(/marseille/i.test(answer), 'the answer names Marseille');
    assert.ok(/877|520/.test(answer.replace(/ | /g, ' ')), 'a figure from the pages');
  }
  console.log(`ultra-test: ok (${URL_ ? 'real model' : 'simulated model'}, ${secs} s)`);
})().catch((e) => { console.error('ultra-test: FAIL', e.message); process.exit(1); });
