// Feedback banner backend. Nothing is sent without a click in the banner. Endpoint: the Fabro feedback Worker
// (site/workers/feedback), or settings.feedbackUrl. If it cannot be reached, the feedback is kept on this computer.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const paths = require('./paths');
const DEFAULT = 'https://feedback.fabro.ufstudios.eu/v1/feedback';

async function send({ rating, comment = '', convId = null, withConv = false, model = '' }) {
  const body = { rating, comment: String(comment).slice(0, 4000), model, version: (self.__info && self.__info.version) || '', at: Date.now() };
  if (withConv && convId) body.conversation = require('./export').build(convId, { anon: true }).json.conversation;
  const url = store.getSettings().feedbackUrl || DEFAULT;
  try {
    const r = await self.host.call('http.request', { url, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeoutMs: 10000 });
    if (r.status >= 200 && r.status < 300) return { sent: true };
    throw new Error('HTTP ' + r.status);
  } catch (e) {
    const f = path.join(paths.dataDir(), 'feedback-pending.json');
    let l = []; try { l = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
    l.push(body); fs.writeFileSync(f, JSON.stringify(l.slice(-50)));
    return { sent: false, kept: true, error: e.message };
  }
}
module.exports = { send };
