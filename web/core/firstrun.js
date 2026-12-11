// First launch (~20 s): measures the machine (video memory, RAM, CPU, disk speed) and picks the default Fabro
// model, the GPU budget and the recommended context. Result in settings.tune; the UI shows it once.
const store = require('./store');
const system = require('./system');

function cpuScore() {
  // ~1.5 s of float work on one thread: relative speed only (a 2020 laptop core ≈ 100).
  const t0 = performance.now(); let x = 0, n = 0;
  while (performance.now() - t0 < 1500) { for (let i = 0; i < 2e5; i++) x += Math.sqrt(i * 1.0001) * Math.sin(i); n++; }
  return { score: Math.round(n / 1.5 / 1.2), sink: x > 0 };
}

function recommend(sp, disk, cpu) {
  const gpu = sp.accel !== 'cpu' ? sp.gpuBudgetGB || 0 : 0;
  const ram = sp.ramBudgetGB || 0;
  const mem = sp.unified ? ram : gpu + ram;
  const reasons = [];
  let model = 'chat';
  if (mem < 6 || (gpu < 3 && cpu.score < 60)) { model = 'chaton'; reasons.push('peu de mémoire ou processeur lent'); }
  if (disk.slow) { reasons.push(`disque lent (${disk.writeMBs} Mo/s)`); if (mem < 10) model = 'chaton'; }
  const ctxChat = gpu >= 10 || (sp.unified && ram >= 16) ? 65536 : gpu >= 6 ? 32768 : 16384;
  const extra = [];
  if (gpu >= 13 || (sp.unified && ram >= 24)) extra.push('guepard');
  if (mem >= 28) extra.push('lion');
  return { model, also: extra, reasons, ctxByModel: { chaton: 8192, chat: ctxChat, guepard: gpu >= 16 ? 65536 : 32768, lion: 32768 }, slowDisk: !!disk.slow };
}

self.ipc.handle('firstrun:run', async () => {
  const step = (i, label) => self.ui('firstrun', { i, label });
  step(0, 'Carte graphique et mémoire');
  const sp = await system.getSpecs();
  step(1, 'Vitesse du processeur');
  await new Promise((r) => setTimeout(r, 50));
  const cpu = cpuScore();
  step(2, 'Vitesse du disque');
  const disk = await self.host.call('sys.diskBench', {}).catch(() => ({ writeMBs: 0, slow: false }));
  step(3, 'Choix du modèle');
  const rec = recommend(sp, disk, cpu);
  const tune = { done: true, at: Date.now(), cpu: cpu.score, disk, gpuGB: sp.gpuBudgetGB || 0, ramGB: sp.ramBudgetGB || 0, accel: sp.accel, ...rec };
  const s = store.getSettings();
  store.setSettings({ tune, ctxByModel: { ...rec.ctxByModel, ...(s.ctxByModel || {}) } });
  return tune;
});

module.exports = { recommend };
