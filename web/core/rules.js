// Learned rules: when the user corrects Fabro on how to answer (« plus court », « en tableau », « arrête de… »),
// Fabro may propose one lasting preference after the reply. Nothing is kept without a click (Garder / Non).
const store = require('./store');
const llm = require('./agent/llm');

const SIGNAL = /\b(trop (long|court|détaillé|technique|compliqué)|plus (court|long|simple|concis|direct|détaillé)|moins (long|de détails|de listes|formel)|arrête|évite|sans (emoji|liste|tableau|markdown|intro)|je préfère|je prefere|toujours|jamais|tutoie|vouvoie|en (tableau|liste|français|anglais|bref)|pas de (liste|tableau|emoji|blabla))\b/i;

const refused = () => (store.getSettings().rules || {}).refused || [];
const norm = (s) => String(s).toLowerCase().replace(/[^a-zà-ÿ0-9 ]/g, '').trim();

async function propose(port, conv, signal) {
  const s = store.getSettings();
  if (s.learnRules === false || conv.ephemeral) return null;
  const users = conv.messages.filter((m) => m.role === 'user');
  const last = users[users.length - 1];
  if (!last || !SIGNAL.test(last.content)) return null;
  if (conv.ruleAskedAt && conv.messages.length - conv.ruleAskedAt < 6) return null;
  conv.ruleAskedAt = conv.messages.length;
  const recent = conv.messages.slice(-6).map((m) => `${m.role === 'user' ? 'Utilisateur' : 'Fabro'} : ${String(m.content).slice(0, 600)}`).join('\n\n');
  const r = await llm.complete(port, { signal, temperature: 0.1, maxTokens: 80, messages: [
    { role: 'system', content: 'Tu lis la fin d\'une conversation. Si l\'utilisateur a exprimé une préférence DURABLE sur la façon de lui répondre (longueur, ton, format, langue), écris-la en une phrase courte à l\'impératif, comme « Réponds en 5 lignes au plus. ». Si c\'est une demande ponctuelle liée à ce sujet, ou s\'il n\'y en a pas, écris seulement : AUCUNE.' },
    { role: 'user', content: recent }] });
  const rule = String(r.text || '').trim().split('\n')[0].replace(/^["«\s]+|["»\s]+$/g, '').slice(0, 160);
  if (!rule || /^aucune/i.test(rule) || rule.length < 8) return null;
  if (refused().some((x) => norm(x) === norm(rule))) return null;
  return rule;
}

function refuse(rule) {
  const r = store.getSettings().rules || {};
  store.setSettings({ rules: { ...r, refused: [...(r.refused || []), rule].slice(-50) } });
}

module.exports = { propose, refuse, SIGNAL };
