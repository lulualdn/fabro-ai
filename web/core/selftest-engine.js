// Real engine round trip (FABRO_SELFTEST=engine): install llama.cpp for this machine, download a tiny model,
// plan + launch through the ported engine.js, ask one question, stop. Needs network.
const path = require('path');
const fs = require('fs');
self.ipc.handle('selftest:engine', async () => {
  const res = [];
  const ok = (name, cond, extra) => res.push({ name, ok: !!cond, extra });
  const t = async (name, f) => { try { await f(); } catch (e) { ok(name, false, `${e.code || ''} ${e.message} ${e.detail || ''}`.slice(0, 600)); } };
  const engine = require('./engine');
  const { downloadFile } = require('./download');
  const paths = require('./paths');
  await engine.init(() => {});
  let meta = null;
  await t('engine install', async () => { const t0 = Date.now(); meta = (await engine.readMeta()) || await engine.install(); ok('engine install', meta && meta.tag, `${meta.tag} ${meta.build} en ${Math.round((Date.now() - t0) / 1000)} s`); });
  if (!meta) return res;
  const file = path.join(paths.sharedDir(), 'models', 'selftest', 'SmolLM2-135M-Instruct-Q4_K_M.gguf');
  await t('download (reprenable)', async () => {
    if (!fs.existsSync(file)) await downloadFile('https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf', file);
    ok('download (reprenable)', fs.statSync(file).size > 50e6, `${Math.round(fs.statSync(file).size / 1e6)} Mo`);
  });
  const model = { id: 'selftest-smol', name: 'SmolLM2 135M', path: file, sizeBytes: fs.existsSync(file) ? fs.statSync(file).size : 0 };
  await t('launch + answer', async () => {
    const t0 = Date.now();
    const inst = await engine.ensure(model, { ctx: 2048 });
    const loadMs = Date.now() - t0;
    const r = await fetch(`http://127.0.0.1:${inst.port}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Say hello.' }], max_tokens: 16, temperature: 0 }) });
    const j = await r.json();
    const text = j.choices && j.choices[0].message.content;
    ok('launch + answer', !!text, `chargé en ${loadMs} ms, args: ${(engine.tuning(model.id) || {}).args.join(' ').slice(0, 200)} → « ${String(text).trim().slice(0, 60)} »`);
  });
  await t('stop', async () => { await engine.stop(); ok('stop', !(await self.host.call('engine.status')).instances.length); });
  return res;
});
