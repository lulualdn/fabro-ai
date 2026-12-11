// spawn / execFile over host.proc.*: output is drained with long-polling reads (no busy loop).
const EventEmitter = require('events');
function spawn(cmd, args = [], opts = {}) {
  const cp = new EventEmitter();
  const mk = () => { const e = new EventEmitter(); e.setEncoding = () => e; return e; };
  cp.stdout = mk(); cp.stderr = mk();
  let id = null; const pending = [];
  cp.stdin = {
    write: (d) => { const data = String(d); if (id == null) pending.push(data); else self.host.call('proc.write', { id, data }).catch(() => {}); return true; },
    end: (d) => { if (d) cp.stdin.write(d); const go = () => self.host.call('proc.write', { id, end: true }).catch(() => {}); if (id == null) pending.push(null); else go(); },
  };
  cp.kill = () => { if (id != null) self.host.call('proc.kill', { id }).catch(() => {}); cp.killed = true; return true; };
  self.host.call('proc.spawn', { cmd, args: args.map(String), cwd: opts.cwd, env: opts.env }).then(async (r) => {
    id = r.id; cp.pid = r.pid; cp.emit('spawn');
    for (const d of pending) { if (d === null) await self.host.call('proc.write', { id, end: true }); else await self.host.call('proc.write', { id, data: d }); }
    for (;;) {
      const o = await self.host.call('proc.read', { id, waitMs: 20000 });
      if (o.out) cp.stdout.emit('data', o.out);
      if (o.err) cp.stderr.emit('data', o.err);
      if (o.exited && !o.out && !o.err) { cp.exitCode = o.code; cp.stdout.emit('end'); cp.emit('exit', o.code); cp.emit('close', o.code); break; }
    }
  }, (e) => { e.code = e.code || 'ENOENT'; cp.emit('error', e); });
  return cp;
}
function execFile(cmd, args, opts, cb) {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  let out = '', err = '';
  const cp = spawn(cmd, args, opts || {});
  const t = opts && opts.timeout ? setTimeout(() => cp.kill(), opts.timeout) : null;
  cp.stdout.on('data', (d) => { out += d; }); cp.stderr.on('data', (d) => { err += d; });
  cp.on('error', (e) => { if (t) clearTimeout(t); cb && cb(e, out, err); });
  cp.on('close', (code) => { if (t) clearTimeout(t); cb && cb(code ? Object.assign(new Error(`exit ${code}`), { code }) : null, out, err); });
  return cp;
}
module.exports = { spawn, execFile };
