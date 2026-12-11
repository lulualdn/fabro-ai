// Projects: chats grouped under a name, with instructions and a summary Fabro keeps up to date (both go into the
// system prompt of every chat of the project). The summary is rewritten in the background after a project chat,
// at most every 6 hours, or on demand.
const db = require('./store/db');
const llm = require('./agent/llm');

let app = null;
const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const H = (ch, fn) => self.ipc.handle(ch, (_e, ...a) => fn(...a));

// Lines added to the system prompt of a chat in this project ('' when none).
function promptBlock(id) {
  const p = id && db.getProject(id); if (!p) return '';
  let out = `## Projet : ${p.name}`;
  if (p.instructions) out += `\nConsignes du projet :\n${String(p.instructions).slice(0, 2000)}`;
  if (p.summary && p.summary.text) out += `\nOù en est le projet (résumé tenu par Fabro) :\n${p.summary.text}`;
  return out;
}

async function summarize(id, port, signal) {
  const p = db.getProject(id); if (!p) return null;
  const chats = db.listConversations({ project: id }).slice(0, 12);
  const parts = [];
  for (const c of chats) {
    const conv = db.getConversation(c.id); if (!conv) continue;
    const body = conv.summary ? conv.summary.text : conv.messages.slice(-6).map((m) => `${m.role === 'user' ? 'Utilisateur' : 'Fabro'} : ${String(m.content).slice(0, 500)}`).join('\n');
    parts.push(`### ${conv.title || 'Sans titre'}\n${body}`);
  }
  if (!parts.length) return null;
  const r = await llm.complete(port, { signal, temperature: 0.2, maxTokens: 500, messages: [
    { role: 'system', content: 'Tu tiens le résumé d\'un projet. À partir des conversations, écris en 8 lignes au plus : le but du projet, les décisions prises, ce qui est fait, ce qui reste à faire. Faits seulement, pas de phrases d\'introduction.' },
    { role: 'user', content: `Projet : ${p.name}\n${p.summary && p.summary.text ? 'Résumé précédent :\n' + p.summary.text + '\n\n' : ''}Conversations :\n${parts.join('\n\n').slice(0, 14000)}` }] });
  const text = String(r.text || '').trim();
  if (!text) return null;
  db.saveProject({ ...p, files: undefined, summary: { text, at: Date.now(), chats: chats.length } });
  return text;
}

// After a chat of the project: refresh the summary when it is old (background, never blocks the reply).
async function afterChat(conv, port, signal) {
  if (!conv.project || conv.ephemeral) return;
  const p = db.getProject(conv.project); if (!p) return;
  const s = p.summary || {};
  if (s.at && Date.now() - s.at < 6 * 3600e3) return;
  await summarize(conv.project, port, signal).catch(() => null);
}

function init(ctx) {
  app = ctx;
  H('projects:create', async (name) => { await app.init(); return db.saveProject({ id: uid(), name: String(name || 'Projet').slice(0, 80), instructions: '' }); });
  H('projects:get', async (id) => { await app.init(); const p = db.getProject(id); if (!p) return null; return { ...p, chats: db.listConversations({ project: id }) }; });
  H('projects:save', async ({ id, name, instructions }) => { await app.init(); const p = db.getProject(id); if (!p) throw new Error('Projet introuvable'); return db.saveProject({ ...p, files: undefined, name: name != null ? String(name).slice(0, 80) : p.name, instructions: instructions != null ? String(instructions).slice(0, 4000) : p.instructions }); });
  H('projects:delete', async (id) => { await app.init(); return db.deleteProject(id); });
  H('conv:move', async (convId, projectId) => { await app.init(); return db.patchConversation(convId, { project: projectId || null }); });
  H('projects:summarize', async (id) => { await app.init(); return app.withEngine((port) => summarize(id, port)); });
}

module.exports = { init, promptBlock, summarize, afterChat };
