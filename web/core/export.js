// Export of a conversation, to join to a bug report: a readable HTML page + the technical JSON (debug data,
// agent notebook, settings that matter). Anonymised by default: the home folder and local paths are masked.
const fs = require('fs');
const path = require('path');
const os = require('os');
const db = require('./store/db');
const paths = require('./paths');

const scrubber = (anon) => {
  if (!anon) return (s) => s;
  const home = os.homedir();
  return (s) => String(s ?? '').split(home).join('~').replace(/[A-Za-z]:\\[^\s"'`)<>]+/g, '[fichier]').replace(/\/(?:Users|home)\/[^/\s"'`)<>]+/g, '~');
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function build(convId, { anon = true } = {}) {
  const c = db.getConversation(convId); if (!c) throw new Error('Conversation introuvable');
  const sc = scrubber(anon);
  const deep = (v) => (typeof v === 'string' ? sc(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v);
  const info = { app: 'Fabro', version: (self.__info && self.__info.version) || '', platform: os.platform(), exported: new Date().toISOString(), anonymised: anon };
  const json = { info, conversation: deep({ id: c.id, title: c.title, created: c.created, messages: c.messages }) };
  const msgs = json.conversation.messages.map((m) => `<section class="${m.role}"><h3>${m.role === 'user' ? 'Toi' : esc(m.model || 'Fabro')}${m.mode && m.mode !== 'chat' ? ' · ' + esc(m.mode) : ''}${m.tokS ? ` · ${m.tokS} tok/s` : ''}</h3><pre>${esc(m.content || '')}</pre>${m.error ? `<p class="err">Erreur : ${esc(m.error)}</p>` : ''}${m.agent ? `<details><summary>Carnet (${(m.agent.notebook || []).length})</summary><ul>${(m.agent.notebook || []).map((n) => `<li><b>${esc(n.kind)}</b> ${esc(n.text)}</li>`).join('')}</ul></details>` : ''}</section>`).join('\n');
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${esc(json.conversation.title || 'Conversation')} — export Fabro</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:820px;margin:32px auto;padding:0 16px;color:#222}h1{font-size:20px}h3{font-size:13px;color:#666;margin:0 0 4px}section{border-top:1px solid #ddd;padding:14px 0}pre{white-space:pre-wrap;font:inherit;margin:0}.user pre{color:#333}.err{color:#b42318}small{color:#888}</style></head>
<body><h1>${esc(json.conversation.title || 'Conversation')}</h1><small>Fabro ${esc(info.version)} · ${esc(info.platform)} · exporté le ${new Date().toLocaleString('fr-FR')}${anon ? ' · anonymisé' : ''}</small>
${msgs}</body></html>`;
  return { html, json };
}

function save(convId, o) {
  const { html, json } = build(convId, o);
  const dir = path.join(paths.outputDir(), 'Exports');
  fs.mkdirSync(dir, { recursive: true });
  const base = `fabro-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
  const h = path.join(dir, base + '.html'), j = path.join(dir, base + '.json');
  fs.writeFileSync(h, html); fs.writeFileSync(j, JSON.stringify(json, null, 1));
  return { html: h, json: j, dir };
}
module.exports = { build, save };
