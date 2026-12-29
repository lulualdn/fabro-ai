// Fabro — less waiting before the first word.
// On a PC without a big graphics card, reading the instructions and the conversation takes most of the wait. So:
//   - begin()  the start of the prompt (instructions, never the messages) is read once per model, kept on disk, and put
//              back in a few milliseconds at the next launch;
//   - ahead()  while the user types, the model is loaded and the conversation so far is read.
// Local llama-server only. Anything that fails here is ignored: the answer then simply reads everything itself.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const paths = require('./paths');

const MARK = 'ZZFABROCUTZZ', KEEP = 8, MAX_BYTES = 1e9;
const dir = () => { const d = paths.inData('cache', 'debuts'); fs.mkdirSync(d, { recursive: true }); return d + path.sep; };
const kwargs = (reasoning) => (reasoning ? {} : { chat_template_kwargs: { enable_thinking: false } }); // same as llm.complete
async function post(port, url, body, signal) {
  const r = await fetch(`http://127.0.0.1:${port}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const j = await r.json(); if (!r.ok || j.error) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status); return j;
}
// The exact text the engine will read, up to where the next user message starts.
async function prefix(port, messages, reasoning, signal) {
  const { prompt } = await post(port, '/apply-template', { messages: [...messages, { role: 'user', content: MARK }], ...kwargs(reasoning) }, signal);
  const i = String(prompt || '').indexOf(MARK); return i > 0 ? prompt.slice(0, i) : '';
}
const read = (port, prompt, signal) => post(port, '/completion', { prompt, n_predict: 0, cache_prompt: true }, signal);

// Reading is fast when the whole model is on the card: nothing to keep on disk then.
const worth = (plan) => !!plan && plan.mode !== 'gpu' && !(plan.shape && plan.shape.unified);
function prune(d) {
  let files = fs.readdirSync(d).filter((f) => f.endsWith('.kv')).map((f) => { const s = fs.statSync(d + f); return { f, size: s.size, at: s.mtimeMs }; }).sort((a, b) => b.at - a.at), sum = 0;
  files.forEach((x, i) => { sum += x.size; if (i >= KEEP || sum > MAX_BYTES) fs.rmSync(d + x.f, { force: true }); });
}

// First message on a freshly loaded model. Reads the instructions, or takes them back from the disk.
async function begin(inst, system, { reasoning = false, signal } = {}) {
  if (!inst || inst.ext || inst.begun) return null; inst.begun = true;
  if (!inst.slots || inst.slots !== dir()) return null; // engine without this option, or another account since the launch
  try {
    const text = await prefix(inst.port, [{ role: 'system', content: system }], reasoning, signal); if (text.length < 200) return null;
    const st = fs.statSync(inst.model.path), file = crypto.createHash('sha256').update([path.basename(inst.model.path), st.size, inst.tag, inst.kv, text].join('|')).digest('hex').slice(0, 24) + '.kv', full = inst.slots + file;
    if (fs.existsSync(full)) {
      try { const r = await post(inst.port, '/slots/0?action=restore', { filename: file }, signal); return { restored: r.n_restored }; }
      catch (e) { if (e.name === 'AbortError') throw e; fs.rmSync(full, { force: true }); } // made by another version of the engine
    }
    await read(inst.port, text, signal);
    const r = await post(inst.port, '/slots/0?action=save', { filename: file }, signal); prune(inst.slots); return { saved: r.n_saved };
  } catch (e) { return { error: e.message }; }
}

// Reads the conversation while the user types. Stopped by the next message: what was read by then stays read.
let ctl = null;
function stop() { if (ctl) { ctl.abort(); ctl = null; } }
async function ahead(inst, messages, { reasoning = false } = {}) {
  stop(); const c = ctl = new AbortController();
  try {
    await begin(inst, messages[0].content, { reasoning, signal: c.signal });
    if (messages.length > 1 && !c.signal.aborted) await read(inst.port, await prefix(inst.port, messages, reasoning, c.signal), c.signal);
    return true;
  } catch { return false; } finally { if (ctl === c) ctl = null; }
}
module.exports = { dir, worth, begin, ahead, stop, prefix, prune };
