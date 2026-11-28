'use strict';
// A local inference server run by Fabro (MLX, LiteRT-LM, ik_llama.cpp…): spawn, wait until it answers
// GET /v1/models, keep it while used, stop it when idle. Same instance shape as engine.js where callers look at it
// (port, busy, lastUsed, status, model) so chat.js can acquire / release it like a llama.cpp instance.
const { spawn } = require('child_process');
const net = require('net');

const live = new Map(); // key → instance
const IDLE_MS = 15 * 60000;

function freePort() {
  return new Promise((ok, ko) => { const s = net.createServer(); s.unref(); s.on('error', ko); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
}
async function waitReady(base, inst, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (inst.proc && inst.proc.exitCode !== null) throw Object.assign(new Error(`The engine stopped while loading: ${inst.log.slice(-3).join(' ').slice(-300)}`), { code: 'ENGINE_EXIT' });
    try { const r = await fetch(base + '/models', { signal: AbortSignal.timeout(3000) }); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 700));
  }
  throw Object.assign(new Error('The engine took too long to start.'), { code: 'TIMEOUT' });
}

// spec: { key, cmd, args(port) → [], env, cwd, model (name sent in requests), label, timeoutMs }
async function ensure(spec) {
  const have = live.get(spec.key);
  if (have && have.status === 'ready' && have.proc && have.proc.exitCode === null) { have.lastUsed = Date.now(); return have; }
  if (have && have.starting) return have.starting;
  const inst = { key: spec.key, label: spec.label, model: { id: spec.key, name: spec.model }, port: 0, proc: null, status: 'loading', busy: 0, lastUsed: Date.now(), log: [], external: true };
  live.set(spec.key, inst);
  inst.starting = (async () => {
    inst.port = await freePort();
    const base = `http://127.0.0.1:${inst.port}/v1`;
    inst.proc = spawn(spec.cmd, spec.args(inst.port), { cwd: spec.cwd, env: { ...process.env, ...(spec.env || {}) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const keep = (d) => { for (const l of String(d).split(/\r?\n/)) if (l.trim()) { inst.log.push(l.slice(0, 400)); if (inst.log.length > 200) inst.log.shift(); } };
    inst.proc.stdout.on('data', keep); inst.proc.stderr.on('data', keep);
    inst.proc.on('error', (e) => keep('spawn error: ' + e.message));
    inst.proc.on('exit', () => { inst.status = 'stopped'; });
    try { await waitReady(base, inst, spec.timeoutMs || 10 * 60000); }
    catch (e) { stop(spec.key); throw e; }
    inst.status = 'ready'; inst.base = base;
    return inst;
  })();
  try { return await inst.starting; } finally { inst.starting = null; }
}
function stop(key) {
  const i = live.get(key); if (!i) return;
  live.delete(key);
  try { if (i.proc && i.proc.exitCode === null) i.proc.kill(); } catch {}
}
function stopAll() { for (const k of [...live.keys()]) stop(k); }
setInterval(() => { for (const i of live.values()) if (!i.busy && i.status === 'ready' && Date.now() - i.lastUsed > IDLE_MS) stop(i.key); }, 60000).unref();

const list = () => [...live.values()].map((i) => ({ key: i.key, label: i.label, status: i.status, port: i.port, busy: i.busy }));
module.exports = { ensure, stop, stopAll, list, freePort };
