// Waiting before the first word, with a real engine: node scripts/warm-test.js <llama-server> <model.gguf>
// Checks that the start of the prompt comes back from the disk, that a second message only reads what is new, and that typing ahead helps.
const Module = require('module'), os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert'); const { spawn } = require('child_process');
const [bin, gguf] = process.argv.slice(2); if (!bin || !gguf) { console.log('warm-test: engine and model not given, skipped'); process.exit(0); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fabro-warm-')); const load = Module._load;
Module._load = function (r, ...a) { return /(^|\/)paths$/.test(r) ? { inData: (...p) => path.join(tmp, ...p), inShared: (...p) => path.join(tmp, ...p), dataDir: () => tmp } : load.call(this, r, ...a); };
const warm = require('../web/core/warm'), freeze = require('../web/core/freeze'), port = 8098;
const sys = 'Tu es Fabro. ' + fs.readFileSync(path.join(__dirname, '../web/core/cahier.js'), 'utf8').match(/const PROMPT = `([\s\S]*?)`;/)[1], note = '- (Préférences) il aime les réponses courtes, avec des exemples concrets\n'.repeat(12);
let proc; const quit = async () => { if (proc) { const p = proc; proc = null; p.kill(); await new Promise((r) => p.once('exit', r)); } };
const boot = async () => { await quit(); proc = spawn(bin, ['-m', gguf, '--port', port, '-c', 4096, '-np', 1, '-t', 3, '--jinja', '-cram', 512, '--slot-save-path', warm.dir()], { stdio: 'ignore' }); for (;;) { try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 50)); } return { port, model: { path: gguf }, slots: warm.dir(), tag: 't', kv: 'f16' }; };
// Tokens really read are what counts; milliseconds depend on what else the machine is doing.
const ask = async (messages, n = 110) => { const j = await (await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, temperature: 0, max_tokens: n, chat_template_kwargs: { enable_thinking: false } }) })).json(); return { text: j.choices[0].message.content, read: j.timings.prompt_n, kept: j.timings.cache_n, ms: Math.round(j.timings.prompt_ms) }; };
const S = { role: 'system', content: sys }, u1 = freeze.withNote({ role: 'user', content: 'Explique la photosynthèse en une phrase.' }, note);
const say = (n, r) => console.log(`ok   ${n} : ${r.read} jetons à lire, ${r.kept} déjà lus, ${r.ms} ms`);
(async () => {
  let i = await boot(); const cold = await ask([S, u1]); assert.ok(cold.kept < 5); say('avant, premier message', cold);
  await ask([S, { role: 'user', content: 'Bonjour' }], 1); const drop = await ask([S, { role: 'user', content: 'Explique la photosynthèse en une phrase.' }, { role: 'assistant', content: cold.text }, freeze.withNote({ role: 'user', content: 'Et la nuit ?' }, note)], 1); say('avant, deuxième message (note déplacée)', drop);
  i = await boot(); let b = await warm.begin(i, sys); assert.ok(b.saved > 100, JSON.stringify(b)); assert.strictEqual(await warm.begin(i, sys), null); console.log(`ok   début gardé : ${b.saved} jetons, ${(fs.readdirSync(warm.dir()).reduce((n, f) => n + fs.statSync(warm.dir() + f).size, 0) / 1e6).toFixed(1)} Mo`);
  i = await boot(); b = await warm.begin(i, sys); assert.ok(b.restored > 100, JSON.stringify(b)); const hot = await ask([S, u1]); assert.ok(hot.kept >= b.restored - 8, JSON.stringify(hot)); assert.strictEqual(hot.text, cold.text); say('premier message, même réponse', hot);
  const next = [S, u1, { role: 'assistant', content: hot.text }, { role: 'user', content: 'Et la nuit ?' }], second = await ask(next, 12); assert.ok(second.kept >= hot.read + hot.kept - 8 && drop.kept < 5, JSON.stringify(second)); /* at worst the last answer is read again */ say('deuxième message', second);
  i = await boot(); await warm.ahead(i, next.slice(0, 3)); const ahead = await ask(next, 12); assert.ok(ahead.read < 40, JSON.stringify(ahead)); assert.strictEqual(ahead.text, second.text); say('après un redémarrage, lu pendant la frappe', ahead);
  i = await boot(); const run = warm.ahead(i, next.slice(0, 3)); setTimeout(() => warm.stop(), 250); assert.strictEqual(await run, false); assert.strictEqual((await ask(next, 12)).text, ahead.text); console.log('ok   envoi pendant la lecture : arrêtée, même réponse');
  const f = fs.readdirSync(warm.dir())[0]; fs.writeFileSync(warm.dir() + f, 'abîmé'); i = await boot(); b = await warm.begin(i, sys); assert.ok(b.saved > 100, JSON.stringify(b)); console.log('ok   fichier abîmé : refait');
  await quit(); fs.rmSync(tmp, { recursive: true });
})().catch(async (e) => { console.error('FAIL', e.message); await quit(); process.exit(1); });
