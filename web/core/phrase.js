// Home phrase of "Nouveau chat". Type picked purely at random: project, day of the year, or a short joke.
// Shown instantly from cache; Fabro Chat rewrites it in the background (at most once a day) when it is already loaded.
const store = require('./store');

const DAYS = [
  [1, 1, 'Bonne année'], [2, 14, 'la Saint-Valentin'], [3, 20, 'le printemps'], [4, 1, 'le 1er avril'], [5, 1, 'le 1er mai'],
  [6, 21, 'la Fête de la musique'], [7, 14, 'le 14 Juillet'], [9, 1, 'la rentrée'], [10, 31, 'Halloween'], [12, 25, 'Noël'], [12, 31, 'le réveillon'],
];
const JOKES = [
  'Mon ventilateur et moi, on a le même rythme quand tu me poses une grosse question.',
  'Je tourne en local : même mes blagues ne quittent pas ton ordinateur.',
  'J\'ai relu toute ma mémoire. Toujours aucune idée de où sont tes clés.',
  'Je suis prêt. Mon café, par contre, c\'est ta carte graphique.',
];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const today = () => new Date().toISOString().slice(0, 10);

function nextEvent(d = new Date()) {
  for (let add = 0; add <= 21; add++) {
    const x = new Date(d.getTime() + add * 864e5);
    const e = DAYS.find(([m, day]) => m === x.getMonth() + 1 && day === x.getDate());
    if (e) return { name: e[2], in: add };
  }
  return null;
}
function topProject(convs, projects) {
  const week = Date.now() - 7 * 864e5;
  const n = new Map();
  for (const c of convs) if (c.project && c.updatedAt > week) n.set(c.project, (n.get(c.project) || 0) + 1);
  const best = [...n.entries()].sort((a, b) => b[1] - a[1])[0];
  if (best) { const p = projects.find((x) => x.id === best[0]); if (p) return { id: p.id, name: p.name, chats: best[1] }; }
  return null;
}

function template(type, ctx) {
  const who = ctx.name ? `, ${ctx.name}` : '';
  if (type === 'project' && ctx.project) return { text: `Prêt à reprendre {${ctx.project.name}}${who} ?`, sub: `Tu y as passé ${ctx.project.chats} chat${ctx.project.chats > 1 ? 's' : ''} cette semaine.`, project: ctx.project.id };
  if (type === 'day' && ctx.event) {
    const e = ctx.event;
    const when = e.in === 0 ? (e.name.startsWith('Bonne') ? e.name : `C'est ${e.name}`) : e.in === 1 ? `Demain, c'est ${e.name}` : `Encore ${e.in} jours avant ${e.name}`;
    return { text: `${when}${who}. On avance sur quoi ?` };
  }
  if (type === 'joke') return { text: pick(JOKES) };
  return { text: `Bonjour${ctx.name ? ' ' + ctx.name : ''}.` };
}

async function get({ name, convs, projects, presets, localFor, engine }) {
  const s = store.getSettings();
  if (s.homePhrase === false) return { text: `Bonjour${name ? ' ' + name : ''}.` };
  const c = s.homePhraseCache;
  if (c && c.day === today() && c.name === name) return c;
  const ctx = { name, project: topProject(convs, projects), event: nextEvent() };
  const types = ['joke']; if (ctx.project) types.push('project'); if (ctx.event) types.push('day');
  const type = pick(types);
  const out = { ...template(type, ctx), type, day: today(), name };
  store.setSettings({ homePhraseCache: out });
  rewrite(out, ctx, presets, localFor, engine).catch(() => {});
  return out;
}

// Fabro Chat rewrites the phrase in its own words, only if it is already loaded (never loads a model for this).
async function rewrite(out, ctx, presets, localFor, engine) {
  const p = presets.models.find((m) => m.key === presets.default);
  const local = await localFor(p); if (!local) return;
  const inst = engine.find(local.id); if (!inst) return;
  const ask = {
    project: `Écris une phrase d'accueil courte (max 10 mots) pour reprendre le projet « ${ctx.project && ctx.project.name} ». Tutoie. Mets le nom du projet entre accolades {}.`,
    day: `Écris une phrase d'accueil courte (max 12 mots) qui fait allusion à ${ctx.event && ctx.event.name} (dans ${ctx.event && ctx.event.in} jours). Tutoie. Termine par une question.`,
    joke: 'Écris une blague très courte et gentille (max 16 mots) d\'une IA locale qui accueille son utilisateur. Tutoie.',
  }[out.type];
  if (!ask) return;
  const r = await fetch(`http://127.0.0.1:${inst.port}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: ask + ' Réponds avec la phrase seule.' }], max_tokens: 48, temperature: 0.9 }) });
  const t = String(((await r.json()).choices || [{}])[0].message.content || '').trim().replace(/^["«\s]+|["»\s]+$/g, '');
  if (t && t.length < 140) store.setSettings({ homePhraseCache: { ...out, text: t } });
}

module.exports = { get, nextEvent, template };
