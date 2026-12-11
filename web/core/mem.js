// Categorised memory (Mon Fabro). Each entry: text, category, origin (said by the user / deduced), date.
// Stored in the memories table: kind = category, source = origin. Read in every mode; written by Agent modes
// (one short extraction after the answer) and by the user in Mon Fabro. Ephemeral chats never touch it.
const db = require('./store/db');
const { complete, parseJson } = require('./agent/llm');

const CATS = { profil: 'Profil', preferences: 'Préférences', projets: 'Projets', personnes: 'Personnes', connaissances: 'Connaissances' };
const catOf = (k) => (CATS[k] ? k : 'connaissances');
const list = () => db.listMemories().map((m) => ({ id: m.id, text: m.text, cat: catOf(m.kind), origin: m.source === 'dit' ? 'dit' : m.source === 'deduit' ? 'deduit' : 'dit', date: m.updated }));
function add(text, cat, origin = 'dit') { return db.addMemory(text, origin === 'deduit' ? 'deduit' : 'dit', catOf(cat)); }
function update(id, { text, cat }) {
  if (text != null) db.updateMemory(id, text);
  if (cat) db.q('UPDATE memories SET kind = ? WHERE id = ?').run(catOf(cat), id);
  return true;
}

// Block for the system prompt: Profil and Préférences always, the rest only when the request mentions them.
function promptBlock(request, max = 1200) {
  const l = list(); if (!l.length) return '';
  const words = new Set(String(request || '').toLowerCase().match(/[a-zà-ÿ0-9]{4,}/g) || []);
  const hit = (t) => (t.toLowerCase().match(/[a-zà-ÿ0-9]{4,}/g) || []).some((w) => words.has(w));
  const pick = l.filter((m) => m.cat === 'profil' || m.cat === 'preferences' || hit(m.text));
  let out = '';
  for (const m of pick) { const line = `- (${CATS[m.cat]}) ${m.text}\n`; if (out.length + line.length > max) break; out += line; }
  return out ? `Ce que tu sais de l'utilisateur (sa mémoire Fabro, il peut la modifier) :\n${out}` : '';
}

// Agent modes: after the answer, keep what the user said about themself (not what the web said).
async function learn(port, request, signal) {
  const r = await complete(port, { signal, temperature: 0.1, maxTokens: 300, json: true, messages: [
    { role: 'system', content: `Tu tiens la mémoire de l'utilisateur. Dans son message, relève seulement ce qu'il dit de lui-même et qui restera vrai : profil, préférences, projets, personnes de son entourage. Pas de faits généraux, pas de choses passagères.\nRéponds en JSON : {"souvenirs":[{"texte":"…","categorie":"profil|preferences|projets|personnes"}]} (liste vide si rien).` },
    { role: 'user', content: String(request).slice(0, 3000) }] });
  const j = parseJson(r.text) || {};
  const out = [];
  for (const s of (Array.isArray(j.souvenirs) ? j.souvenirs : []).slice(0, 3)) {
    const t = String(s.texte || '').trim(); if (t.length < 6) continue;
    out.push(add(t, s.categorie, 'deduit'));
  }
  return out.filter(Boolean).length;
}
module.exports = { CATS, list, add, update, remove: (id) => db.deleteMemory(id), promptBlock, learn };
