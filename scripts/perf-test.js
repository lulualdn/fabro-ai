// Offline tests of the resource governor, autotune planning and flag capability filtering on synthetic machines.
// Usage: node scripts/perf-test.js
const Module = require('module'); const os = require('os'); const path = require('path'); const fs = require('fs'); const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fabro-perf-'));
const orig = Module._load;
Module._load = function (req, ...r) {
  if (req === 'electron') return { app: { getPath: () => tmp, isPackaged: false, getVersion: () => '0.0.0' }, powerMonitor: { on() {}, isOnBatteryPower: () => false } };
  return orig.call(this, req, ...r);
};
process.env.FABRO_DATA = tmp;
const store = require('../web/core/store'); store.init();
const governor = require('../web/core/governor');
const autotune = require('../web/core/autotune');
const memory = require('../web/core/memory');
const system = require('../web/core/system');
const storage = require('../web/core/storage');

let n = 0; const ok = (name) => { n++; console.log('  ✓', name); };

// A synthetic GGUF shape (no file needed): memory.plan reads the shape through shapeOf; give a fake path and patch.
const fakeShape = { layers: 42, headsKv: 4, keyLen: 256, valLen: 256, emb: 2560, ctxTrain: 131072, window: true };
const realShape = memory.shapeOf;
const planFn = (model, o, sp) => {
  memory.shapeOf = () => fakeShape;
  return memory.plan({ ...model, parts: [], path: '' }, o, sp);
};
// memory.plan calls the module-local shapeOf, so instead build models whose size we control and rely on defaults
const model = (gb, name = 'Gemma 4 E4B') => ({ id: name, name, path: '/nonexistent.gguf', sizeBytes: gb * 2 ** 30 });

const MACHINES = {
  laptop8: { specs: { platform: 'win32', ramGB: 8, accel: 'cpu', gpus: [{ name: 'Intel UHD', vendor: 'intel', vramGB: 1 }], unified: false, gpuBudgetGB: 0 }, topo: system.shapeTopology({ logical: 8, physical: 4, model: 'Intel(R) Core(TM) i5-8250U', platform: 'win32' }) },
  desk3060: { specs: { platform: 'win32', ramGB: 16, accel: 'cuda', gpus: [{ name: 'NVIDIA GeForce RTX 3060', vendor: 'nvidia', vramGB: 12 }], unified: false, gpuBudgetGB: 11 }, topo: system.shapeTopology({ logical: 20, physical: 14, model: '12th Gen Intel(R) Core(TM) i7-12700F', platform: 'win32' }) },
  m1: { specs: { platform: 'darwin', ramGB: 8, accel: 'metal', gpus: [{ name: 'Apple M1', vendor: 'apple', vramGB: null }], unified: true, gpuBudgetGB: 5.6 }, topo: system.shapeTopology({ logical: 8, physical: 8, perf: 4, eff: 4, platform: 'darwin' }) },
  quad: { specs: { platform: 'linux', ramGB: 16, accel: 'cpu', gpus: [], unified: false, gpuBudgetGB: 0 }, topo: system.shapeTopology({ logical: 4, physical: 4, platform: 'linux' }) },
};

console.log('topology');
{
  const t = MACHINES.desk3060.topo;
  assert.deepStrictEqual([t.perf, t.eff, t.hybrid], [6, 8, true]); ok('12700F: 6 P + 8 E cores from WMI counts');
  assert.strictEqual(system.shapeTopology({ logical: 12, physical: 6, model: 'AMD Ryzen 5 5600X', platform: 'win32' }).perf, 6); ok('Ryzen 5600X: 6 cores, SMT not counted');
  assert.strictEqual(MACHINES.m1.topo.perf, 4); ok('M1: 4 performance cores');
}

console.log('threads');
{
  const th = (m, o) => governor.threadsFor(MACHINES[m].topo, { lim: governor.DEFAULT_LIMITS, ...o }).threads;
  assert.strictEqual(th('desk3060'), 5); ok('hybrid i7: P cores − 1, never E cores / all 20 logical');
  assert.strictEqual(th('desk3060', { gpuFull: true }), 4); ok('full GPU offload: at most 4 threads');
  assert.strictEqual(th('laptop8'), 3); ok('4-core laptop: 3 threads');
  assert.strictEqual(th('laptop8', { mode: 'eco' }), 1); ok('on battery (eco): halved');
  assert.strictEqual(th('quad'), 3); ok('4 cores without GPU: 3 threads');
  assert.strictEqual(governor.threadsFor(MACHINES.quad.topo, { lim: { ...governor.DEFAULT_LIMITS, threads: 4 } }).threads, 4); ok('limits.threads override wins');
  for (const m of Object.keys(MACHINES)) assert.ok(th(m) < MACHINES[m].topo.logical, m);
  ok('never every logical core');
}

console.log('headroom & budgets');
const lim = governor.DEFAULT_LIMITS;
{
  const hr = governor.headroom(MACHINES.laptop8.specs, lim);
  assert.strictEqual(hr.ramGB, 1.48); assert.strictEqual(governor.headroom({ ramGB: 32 }, lim).ramGB, 2.92); ok('RAM kept free follows the machine: 1.5 GB on 8 GB, 2.9 GB on 32 GB');
  const lin = governor.budget({ ...MACHINES.desk3060.specs, platform: 'linux' }, { lim, live: { availRamGB: 6 } }), win = governor.budget({ ...MACHINES.desk3060.specs, platform: 'win32' }, { lim, live: { availRamGB: 6 } });
  assert.ok(win.ramGB > lin.ramGB + 1, `${win.ramGB} vs ${lin.ramGB}`); ok(`Windows: part of what other apps hold counts as reachable (${win.ramGB} GB vs ${lin.ramGB} GB)`);
  const b = governor.budget(MACHINES.desk3060.specs, { lim, live: { availRamGB: 9, gpu: { usedGB: 1.6, totalGB: 12 } } });
  assert.ok(b.vramGB < 12 - 1.6 && b.vramGB > 8, 'vram budget ' + b.vramGB); ok(`RTX 3060 with 1.6 GB used by the desktop: ${b.vramGB} GB usable (not 0.92 × 12 = 11)`);
  assert.ok(b.why.some((w) => /video memory/.test(w))); ok('explains other apps\' VRAM use');
  const m1 = governor.budget(MACHINES.m1.specs, { lim, live: { availRamGB: 4 } });
  assert.ok(m1.vramGB <= 8 * 0.72 && m1.vramGB < 4, 'm1 ' + m1.vramGB); ok(`Apple 8 GB: unified budget ${m1.vramGB} GB follows free memory`);
  const fab = governor.budget(MACHINES.desk3060.specs, { lim, live: { availRamGB: 6, gpu: { usedGB: 7, totalGB: 12 } }, fabro: { ramGB: 1, vramGB: 5.5 } });
  assert.ok(fab.vramGB > 9, 'own models count as free ' + fab.vramGB); ok('Fabro\'s own loaded models count as evictable');
}

console.log('plan fitting');
{
  const bud = (m, live) => governor.budget(MACHINES[m].specs, { lim, live });
  // 5 GB model (Gemma 4 E4B Q4) on the 3060: full offload
  let f = governor.fitPlan(memory.plan, model(5), { ctx: 8192, gpuLayers: -1, kvType: 'f16' }, MACHINES.desk3060.specs, bud('desk3060', { availRamGB: 10, gpu: { usedGB: 1.2, totalGB: 12 } }), { lim });
  assert.strictEqual(f.plan.mode, 'gpu'); assert.ok(f.fits); ok('E4B on RTX 3060: all layers on the GPU');
  // 12 GB model on the 3060 with a browser using 3 GB: split, not overflow into shared memory
  f = governor.fitPlan(memory.plan, model(12, 'gpt-oss 20B'), { ctx: 8192, gpuLayers: -1, kvType: 'f16' }, MACHINES.desk3060.specs, bud('desk3060', { availRamGB: 10, gpu: { usedGB: 3, totalGB: 12 } }), { lim });
  assert.ok(f.plan.vramGB <= f.budget.vramGB + 0.05, `vram ${f.plan.vramGB} <= ${f.budget.vramGB}`); assert.ok(!f.refused); ok(`20B on 3060 with 3 GB used elsewhere: ${f.plan.mode} (${f.plan.vramGB} GB VRAM ≤ budget)`);
  // the same with only 5 GB of RAM free: experts do not fit in RAM → whole layers on the GPU instead, never refused
  f = governor.fitPlan(memory.plan, model(12, 'gpt-oss 20B'), { ctx: 8192, gpuLayers: -1, kvType: 'f16' }, MACHINES.desk3060.specs, bud('desk3060', { availRamGB: 5, gpu: { usedGB: 1.5, totalGB: 12 } }), { lim });
  assert.ok(!f.refused && f.plan.ctx >= 4096, JSON.stringify(f.steps)); assert.ok(f.plan.vramGB <= f.budget.vramGB + 0.05); ok(`20B on 3060 with 5 GB of RAM free: ${f.plan.mode}, ${f.plan.ramGB} GB RAM, ${f.fits ? 'fits' : f.tight ? 'tight' : 'slow'} (${f.steps.join(', ') || 'as is'})`);
  // 5 GB model on the 8 GB laptop with 4 GB free: context shrinks or refused, never swap
  f = governor.fitPlan(memory.plan, model(5), { ctx: 8192, gpuLayers: -1, kvType: 'f16' }, { ...MACHINES.laptop8.specs }, bud('laptop8', { availRamGB: 4 }), { lim });
  assert.ok(!f.refused && f.plan.ctx >= 4096 && (f.fits || f.tight || f.slow)); ok(`5 GB model, 8 GB laptop, 4 GB free: ${f.fits ? 'fits' : f.tight ? 'tight' : 'slow'} after ${f.steps.join(', ')}`);
  // a 2 GB model on the same laptop: fits
  f = governor.fitPlan(memory.plan, model(2, 'Qwen 3B'), { ctx: 8192, gpuLayers: -1, kvType: 'f16' }, MACHINES.laptop8.specs, bud('laptop8', { availRamGB: 5.5 }), { lim });
  assert.ok(f.fits && f.plan.mode === 'cpu'); ok('2 GB model on the laptop: CPU, fits');
  // explicit ctx is never changed; more than the free memory = slow mode, not a refusal
  f = governor.fitPlan(memory.plan, model(7), { ctx: 32768, gpuLayers: -1, kvType: 'f16' }, MACHINES.laptop8.specs, bud('laptop8', { availRamGB: 4 }), { lim, explicit: { ctx: true } });
  assert.strictEqual(f.plan.ctx, 32768); assert.ok(!f.refused && f.slow); ok('explicit context kept; bigger than the free memory: slow mode (read from the disk)');
  // far more than the whole memory: refused (the engine falls back to a smaller model)
  f = governor.fitPlan(memory.plan, model(30), { ctx: 8192, gpuLayers: -1, kvType: 'f16' }, MACHINES.laptop8.specs, bud('laptop8', { availRamGB: 4 }), { lim });
  assert.ok(f.refused); ok('30 GB model on an 8 GB laptop: refused');
  f = governor.fitPlan(memory.plan, model(30), { ctx: 8192, gpuLayers: -1, kvType: 'f16' }, MACHINES.laptop8.specs, bud('laptop8', { availRamGB: 4 }), { lim: { ...lim, allowSwap: true } });
  assert.ok(!f.refused); ok('allowSwap lets it through');
  // Apple 8 GB: unified budget
  f = governor.fitPlan(memory.plan, model(5), { ctx: 8192, gpuLayers: -1, kvType: 'f16' }, MACHINES.m1.specs, bud('m1', { availRamGB: 5 }), { lim });
  assert.ok(!f.refused); ok(`5 GB model on an 8 GB Mac: ${f.plan.mode} ctx ${f.plan.ctx}, ${f.fits ? 'fits' : f.tight ? 'tight' : 'slow'}`);
}

console.log('autotune planning');
const caps = autotune.parseHelp(fs.existsSync('/tmp/llama-help.txt') ? fs.readFileSync('/tmp/llama-help.txt', 'utf8') : [
  '-t,    --threads N   number of threads', '-tb,   --threads-batch N', '-c,    --ctx-size N', '-b,    --batch-size N', '-ub,   --ubatch-size N',
  '-fa,   --flash-attn [on|off|auto]       set Flash Attention use', '-ngl,  --gpu-layers, --n-gpu-layers N', '-np,   --parallel N', '-ctk,  --cache-type-k TYPE', '-ctv,  --cache-type-v TYPE',
  '-cram, --cache-ram N', '-cmoe, --cpu-moe', '--poll <0...100>', '-m,    --model FNAME', '--host HOST', '--port PORT', '--jinja', '--cache-reuse N', '-mm,   --mmproj FILE', '--embedding, --embeddings', '--rerank, --reranking',
  '--prio N', '--numa TYPE', '--no-warmup', '--metrics', '--slots'].join('\n'));
{
  const tune = (m, gb, live) => autotune.tune(model(gb), { ctx: 8192, gpuLayers: -1, threads: 0, kvType: 'f16', flashAttn: 'auto' },
    { specs: MACHINES[m].specs, topo: MACHINES[m].topo, caps, budget: governor.budget(MACHINES[m].specs, { lim, live }), mode: 'balanced', explicit: {}, planFn: memory.plan });
  const flags = (t) => autotune.materialize(t.pairs, 1234, caps).args;
  let t = tune('desk3060', 5, { availRamGB: 10, gpu: { usedGB: 1.2, totalGB: 12 } });
  let a = flags(t);
  assert.strictEqual(a[a.indexOf('-ngl') + 1], '999'); assert.strictEqual(a[a.indexOf('-t') + 1], '4'); assert.strictEqual(a[a.indexOf('--poll') + 1], '0');
  ok(`3060 + E4B: ${t.summary.text}; poll 0; argv ${a.slice(6).join(' ')}`);
  assert.ok(+a[a.indexOf('-cram') + 1] <= 4096); ok('prompt cache bounded (llama-server default is 8 GB)');
  t = tune('laptop8', 2, { availRamGB: 5 }); a = flags(t);
  assert.strictEqual(a[a.indexOf('-ngl') + 1], '0'); assert.ok(a.includes('-ub')); assert.ok(+a[a.indexOf('-cram') + 1] <= 1024);
  ok(`8 GB laptop + 2 GB model: ${t.summary.text}, small batches, cache ${a[a.indexOf('-cram') + 1]} MB`);
  t = tune('m1', 2.5, { availRamGB: 5 }); assert.ok(t.plan.ngl > 0); ok(`M1 8 GB: ${t.summary.text}`);
  t = tune('quad', 2, { availRamGB: 12 }); a = flags(t); assert.strictEqual(a[a.indexOf('-t') + 1], '3'); assert.ok(!a.includes('--poll')); ok(`4 cores no GPU: ${t.summary.text}`);
  // explicit user values win
  const e = autotune.tune(model(5), { ctx: 4096, gpuLayers: 20, threads: 12, kvType: 'f16', flashAttn: 'auto' }, { specs: MACHINES.desk3060.specs, topo: MACHINES.desk3060.topo, caps, budget: governor.budget(MACHINES.desk3060.specs, { lim }), explicit: { threads: true, gpuLayers: true, ctx: true }, planFn: memory.plan });
  a = flags(e); assert.strictEqual(a[a.indexOf('-t') + 1], '12'); assert.strictEqual(a[a.indexOf('-ngl') + 1], '20'); assert.strictEqual(a[a.indexOf('-c') + 1], '4096'); ok('explicit modelProfiles values win (threads 12, ngl 20, ctx 4096)');
  assert.deepStrictEqual(autotune.explicitKeys({ ctx: 8192, threads: 0, gpuLayers: -1 }, {}), {}); ok('shipped defaults count as "auto"');
  assert.deepStrictEqual(autotune.explicitKeys({ threads: 8 }, { ctx: 16384 }), { ctx: true, threads: true }); ok('changed global or profile values count as explicit');
  // cached benchmark result is applied
  const b = autotune.tune(model(2), { ctx: 8192, gpuLayers: -1, threads: 0, kvType: 'f16' }, { specs: MACHINES.quad.specs, topo: MACHINES.quad.topo, caps, budget: governor.budget(MACHINES.quad.specs, { lim, live: { availRamGB: 12 } }), explicit: {}, bench: { threads: 2, poll: 0, tokPerSec: 21.5 }, planFn: memory.plan });
  assert.strictEqual(b.summary.threads, 2); assert.match(b.summary.text, /21.5 tok\/s/); ok(`benchmark winner applied: ${b.summary.text}`);
  const c = autotune.candidates({ threads: 5, poll: null }, MACHINES.desk3060.topo, false);
  assert.ok(c.length >= 2 && c.length <= 3); ok(`2-3 benchmark candidates: ${c.map((x) => x.name).join(', ')}`);
}

console.log('sharing between card and memory');
{
  const full = autotune.parseHelp(['-m,    --model FNAME', '--host HOST', '--port PORT', '-c,    --ctx-size N', '-np,   --parallel N', '-ngl,  --gpu-layers, --n-gpu-layers N', '-t,    --threads N', '-fa,   --flash-attn [on|off|auto]', '--jinja', '--cache-reuse N', '--poll <0...100>',
    '-cmoe, --cpu-moe', '-ncmoe, --n-cpu-moe N', '-ncffn, --n-cpu-ffn N', '--moe-cache-mib N', '--moe-cache-cpu-share F', '-cram, --cache-ram N', '-lm,   --load-mode MODE', '--slot-save-path PATH', '-ctk,  --cache-type-k TYPE', '-ctv,  --cache-type-v TYPE'].join('\n'));
  const big = { ...MACHINES.desk3060.specs, ramGB: 32 }, live = { availRamGB: 24, gpu: { usedGB: 1.2, totalGB: 12 } }, budget = governor.budget(big, { lim, live });
  const tune = (gb, name, c, extra = {}) => autotune.tune(model(gb, name), { ctx: 8192, gpuLayers: -1, threads: 0, kvType: 'f16', flashAttn: 'auto', ...extra }, { specs: big, topo: MACHINES.desk3060.topo, caps: c, budget, mode: 'balanced', explicit: {}, planFn: memory.plan });
  const old = tune(17, 'Gemma 4 26B A4B', caps), now = tune(17, 'Gemma 4 26B A4B', full), f = (t, c) => autotune.materialize(t.pairs, 1, c).args.join(' ');
  assert.ok(/--cpu-moe/.test(f(old, caps)) && old.plan.nCpuMoe === old.plan.layers); ok('older engine: all the experts in RAM, as before');
  assert.ok(/--n-cpu-moe \d+/.test(f(now, full)) && !/--cpu-moe/.test(f(now, full).replace('--n-cpu-moe', ''))); assert.ok(now.plan.vramGB <= budget.vramGB && now.plan.ramGB < old.plan.ramGB - 2);
  ok(`26B A4B on a 3060: ${now.plan.layers - now.plan.nCpuMoe}/${now.plan.layers} expert layers on the card, ${old.plan.ramGB} → ${now.plan.ramGB} GB of RAM, ${now.plan.vramGB}/${budget.vramGB} GB of VRAM`);
  assert.ok(!now.extra && now.ways.map((w) => w.name).join() === 'cache,cache-cpu'); ok('expert cache: proposed for measuring, never used before');
  const won = tune(17, 'Gemma 4 26B A4B', full, { sharing: 'cache' }); assert.ok(won.extra.some((p) => p[0] === '--moe-cache-mib' && p[1] >= 512)); ok(`once measured: ${won.extra.map((p) => p.join(' ')).slice(1).join(' ')}`);
  const dense = tune(16, 'Qwen 27B', full); assert.strictEqual(dense.plan.mode, 'split'); assert.deepStrictEqual(dense.ways.map((w) => w.name), ['ffn']); ok(`dense model too big for the card: ${dense.ways[0].pairs.map((p) => p.join(' ')).join(' ')} to be measured`);
  assert.deepStrictEqual(tune(5, 'E4B', full).ways, []); ok('model that fits on the card: nothing to try');
  assert.strictEqual(autotune.candidates({ threads: 4, poll: 0 }, MACHINES.desk3060.topo, true, now.ways).length, 4);
}

console.log('accelerators');
{
  const arena = require('../web/core/arena'), dir = path.join(tmp, 'acc'); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, 'mtp-x.gguf'); fs.writeFileSync(f, 'x');
  const help = (types) => `--spec-type none,${types}\n    comma-separated list of types of speculative decoding to use\n--spec-draft-n-max N\n--spec-draft-p-min P`;
  const now = arena.specOptions(help('draft-simple,draft-eagle3,draft-mtp,draft-dflash,draft-dspark,draft-dflash2,draft-lilicorr,ngram-simple,ngram-map-k,ngram-map-k4v,ngram-mod,ngram-cache')), old = arena.specOptions('--spec-type mtp,ngram-mod\n--draft-max N');
  assert.ok(now.types.has('draft-dflash2') && !now.types.has('dflash2') && now.types.has('draft-mtp') && now.types.has('ngram-map-k') && now.pMin); assert.ok(old.types.has('mtp') && old.draftFlag === '--draft-max' && !old.pMin); ok('names read from the engine\'s own help, old and new');
  const m = { path: path.join(dir, 'm.gguf'), accel: [{ kind: 'mtp', path: f }] }, v = arena.variants(m, now); assert.deepStrictEqual(v.map((x) => x.id), ['base', 'ngram', 'mtp-2', 'mtp-4']);
  assert.strictEqual(v[3].pairs.map((p) => p.join(' ')).join(' '), `--spec-type draft-mtp -md ${f} --spec-draft-n-max 4 --spec-draft-p-min 0.5`); ok('MTP file next to the model: two variants to measure');
  assert.strictEqual(arena.variants(m, old)[2].pairs[0][1], 'mtp'); assert.strictEqual(arena.variants({ ...m, accel: [{ kind: 'mtp', path: f + '.gone' }] }, now).length, 2); ok('missing file: ignored');
  assert.strictEqual(arena._same('Le ciel est bleu à cause de la diffusion de la lumière, plus forte.', 'Le ciel est bleu à cause de la diffusion de la lumière, très forte.'), true); assert.strictEqual(arena._same('Le ciel', 'the the the the'), false); ok('late rounding differences accepted, garbage refused');
  const light = memory.plan({ path: '/none', sizeBytes: 5 * 2 ** 30 }, { ctx: 4096 }, MACHINES.desk3060.specs), heavy = memory.plan({ path: '/none', sizeBytes: 5 * 2 ** 30, accelBytes: 6e8 }, { ctx: 4096 }, MACHINES.desk3060.specs);
  assert.ok(heavy.weightsGB > light.weightsGB + 0.5); ok('its memory is counted');
}

console.log('embedding table');
{
  // a tiny GGUF with a table between two tensors
  const gguf = require('../web/core/gguf'), str = (x) => { const b = Buffer.alloc(8 + x.length); b.writeBigUInt64LE(BigInt(x.length)); b.write(x, 8); return b; }, u32 = (x) => { const b = Buffer.alloc(4); b.writeUInt32LE(x); return b; }, u64 = (x) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(x)); return b; };
  const make = (list, name) => { const t = list.map(([n, off]) => Buffer.concat([str(n), u32(1), u64(8), u32(0), u64(off)])); let h = Buffer.concat([Buffer.from('GGUF'), u32(3), u64(list.length), u64(1), str('general.architecture'), u32(8), str('gemma4'), ...t]); h = Buffer.concat([h, Buffer.alloc((32 - h.length % 32) % 32)]); const f = path.join(tmp, name); fs.writeFileSync(f, Buffer.concat([h, Buffer.alloc(9600)])); return f; };
  assert.strictEqual(gguf.tableBytes(make([['a.weight', 0], ['per_layer_token_embd.weight', 3200], ['b.weight', 8000]], 't1.gguf')), 4800);
  assert.strictEqual(gguf.tableBytes(make([['a.weight', 0], ['per_layer_token_embd.weight', 3200]], 't2.gguf')), 6400);
  assert.strictEqual(gguf.tableBytes(make([['a.weight', 0]], 't3.gguf')), 0); ok('size read from the file header, wherever the table is');
  const m = { path: '/none', sizeBytes: 5 * 2 ** 30, tableBytes: 1.8 * 2 ** 30 }, small = { accel: 'cuda', gpuBudgetGB: 3.4, ramBudgetGB: 8 };
  const ram = memory.plan(m, { ctx: 4096, lazy: false }, small), disk = memory.plan(m, { ctx: 4096, lazy: true }, small), before = memory.plan({ ...m, tableBytes: 0 }, { ctx: 4096 }, small);
  assert.ok(ram.ngl > before.ngl && Math.abs(ram.ramGB - disk.ramGB - 1.8) < 0.02 && ram.tableOn === 'ram' && disk.tableOn === 'disk'); ok(`4 GB card: ${before.ngl} → ${ram.ngl} layers on it, and 1.8 GB of RAM less with the table on the disk`);
  const pc = { accel: 'cuda', gpuBudgetGB: 11, ramBudgetGB: 24 }, qwen4 = { path: '/none', name: 'Qwen4-35B-A3B', sizeBytes: 35.18e9, tableBytes: 11.52e9 };
  const big = memory.plan(qwen4, { ctx: 16384, moeSplit: true, kvType: 'q8_0' }, pc), full = memory.plan(qwen4, { ctx: 16384, moeSplit: true, kvType: 'q8_0', lazy: false }, pc);
  assert.ok(big.tableOn === 'disk' && big.fits && big.vramGB <= 11 && Math.abs(full.ramGB - big.ramGB - big.tableGB) < 0.02); ok(`Fabro Lion, 12 GB card: ${big.vramGB} GB on it, ${big.ramGB} GB of RAM, ${big.tableGB} GB on the disk`);
}

console.log('capability filtering');
{
  assert.ok(caps.flags.has('-cram') && caps.faValue); ok(`--help parsed: ${caps.count} flags, -fa takes on|off|auto`);
  const r = autotune.filterArgs([['-m', 'x'], ['--mlock'], ['-cram', 512], ['--made-up-flag', 1], ['-fa', 'auto']], caps);
  assert.deepStrictEqual(r.args, ['-m', 'x', '-cram', '512', '-fa', 'auto']); assert.deepStrictEqual(r.dropped, ['--mlock', '--made-up-flag']); ok('unknown flags dropped with their values');
  const old = autotune.parseHelp('-m,    --model FNAME\n-fa,   --flash-attn   enable Flash Attention (default: disabled)\n-c,    --ctx-size N\n' + Array.from({ length: 30 }, (_, i) => `--opt${i} N`).join('\n'));
  assert.strictEqual(old.faValue, false);
  assert.deepStrictEqual(autotune.filterArgs([['-fa', 'auto'], ['-cram', 1], ['-c', 4096]], old).args, ['-c', '4096']); ok('old build: "-fa auto" dropped (switch form), -cram dropped');
  assert.deepStrictEqual(autotune.filterArgs([['-fa', 'on']], old).args, ['-fa']); ok('old build: "-fa on" → "-fa"');
  assert.deepStrictEqual(autotune.filterArgs([['-tb', 4], ['-m', 'x']], null).args, ['-m', 'x']); ok('unreadable --help: legacy flag set only');
}

console.log('queue');
(async () => {
  const order = [];
  const job = (p, label, ms) => governor.acquire({ priority: p, label }).then(async (rel) => { order.push(label); await new Promise((r) => setTimeout(r, ms)); rel(); });
  const all = [job('user', 'u1', 30), job('bg', 'title', 5), job('sub', 's1', 5), job('user', 'u2', 5), job('sub', 's2', 5)];
  await Promise.all(all);
  assert.deepStrictEqual(order, ['u1', 'u2', 's1', 's2', 'title']); ok(`one at a time, user > sub-agents > background: ${order.join(' → ')}`);
  const ctrl = new AbortController();
  const hold = await governor.acquire({ priority: 'user' });
  const waiting = governor.acquire({ priority: 'bg', signal: ctrl.signal }).then(() => 'got', (e) => e.name);
  ctrl.abort(); assert.strictEqual(await waiting, 'AbortError'); hold(); ok('an aborted waiter leaves the queue');
  // aging: a background job waiting long enough goes before a fresh sub-agent
  const Q = governor._Q; const old = Q.waiting; void old;
  let gotBg = false; const h2 = await governor.acquire({ priority: 'user' });
  const pbg = governor.acquire({ priority: 'bg' }).then((r) => { gotBg = true; r(); });
  Q.waiting[0].at -= 100000; // pretend it waited 100 s
  const psub = governor.acquire({ priority: 'sub' }).then((r) => { assert.ok(gotBg, 'aged bg first'); r(); });
  h2(); await Promise.all([pbg, psub]); ok('aging: background work is delayed, never starved');
  let calls = 0; const g = governor.gated(async () => { calls++; return 7; }, { local: false });
  assert.strictEqual(await g(), 7); assert.strictEqual(governor.queueState().active.length, 0); ok('cloud providers bypass the queue');

  console.log('pressure watcher');
  const unloaded = [];
  const realAvail = system.availableRamGB;
  system.availableRamGB = async () => 0.3;
  governor.init({ engine: { instances: () => [{ key: 'a', model: { id: 'a', name: 'A' }, plan: { ramGB: 3, vramGB: 0 }, busy: 0, lastUsed: 1, pinned: false }, { key: 'b', model: { id: 'b', name: 'B' }, plan: { ramGB: 3, vramGB: 0 }, busy: 1, lastUsed: 0, pinned: false }], unload: async (v) => unloaded.push(v.model.id) } });
  const events = []; governor.on('pressure', (p) => events.push(p));
  await governor.checkPressure();
  assert.deepStrictEqual(unloaded, ['a']); assert.strictEqual(events[0].kind, 'ram'); ok('low RAM: the idle model is unloaded, the busy one never');
  system.availableRamGB = realAvail; governor.stopWatcher();

  console.log('storage');
  assert.strictEqual(storage.classifyWin({ DriveType: 3, Bus: 'SATA', Media: 'HDD' }).kind, 'hdd');
  assert.strictEqual(storage.classifyWin({ DriveType: 3, Bus: 'NVMe', Media: 'SSD' }).kind, 'ssd');
  assert.strictEqual(storage.classifyWin({ DriveType: 2, Bus: 'USB' }).kind, 'usb');
  assert.strictEqual(storage.classifyWin({ DriveType: 4 }).kind, 'network'); ok('Windows: HDD / NVMe / USB / network');
  assert.strictEqual(storage.classifyMac('   Solid State:              No\n   Protocol:                 SATA\n').kind, 'hdd');
  assert.strictEqual(storage.classifyMac('   Protocol:                 USB\n   Device Location:          External\n   Solid State:              Yes\n').kind, 'usb');
  assert.strictEqual(storage.classifyMac('   Protocol:                 Apple Fabric\n   Solid State:              Yes\n   Device Location:          Internal\n').kind, 'ssd'); ok('macOS diskutil: HDD / USB / internal SSD');
  assert.strictEqual(storage.classifyLinux({ devName: 'sda', sys: '/sys/devices/pci0000:00/usb2/2-1', rot: '0', rem: '1' }).kind, 'usb');
  assert.strictEqual(storage.classifyLinux({ devName: 'sdb', rot: '1', rem: '0' }).kind, 'hdd');
  assert.strictEqual(storage.classifyLinux({ devName: 'nvme0n1', rot: '0', rem: '0' }).kind, 'ssd');
  assert.strictEqual(storage.classifyLinux({ devName: 'mmcblk0' }).kind, 'sd'); ok('Linux sysfs: USB / HDD / NVMe / SD');

  memory.shapeOf = realShape; void planFn;
  console.log(`perf-test: all ${n} passed`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
