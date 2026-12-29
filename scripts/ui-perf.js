// What the interface itself costs: script time while a long answer is written, and work done while nothing happens.
// Usage: node scripts/ui-perf.js   (prints one JSON line; Chromium, invented data)
const { open, done } = require('./lib/web-ui.js');
(async () => {
  const out = {};
  { // idle home, 4 s, processor time of the page
    const { page, close } = await open({ fake: { many: true }, storage: { 'fabro.glassSw': '0NVIDIA GeForce RTX 3060' } }); await page.waitForTimeout(1200); const c = await page.context().newCDPSession(page); await c.send('Performance.enable');
    const m = async () => Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); const a = await m(); await page.waitForTimeout(4000); const b = await m();
    out.idleBusyPct = +((b.TaskDuration - a.TaskDuration) / 4 * 100).toFixed(1); out.idleScriptPct = +((b.ScriptDuration - a.ScriptDuration) / 4 * 100).toFixed(1); out.heapMB = +(b.JSHeapUsedSize / 1e6).toFixed(1); await close();
  }
  { // a 6 000 word answer: tokens pushed at 60 updates a second
    const { page, close } = await open({ storage: { 'fabro.glassSw': '0NVIDIA GeForce RTX 3060' } }); await page.evaluate(() => { const S = window.FabroUI.state(); S.conv = { id: 'p', title: 'Long', messages: [{ role: 'user', content: 'Raconte' }, { role: 'assistant', content: '', model: 'chat' }] }; S.view = 'chat'; S.streaming = 'p'; window.FabroUI.api.render(); });
    const c = await page.context().newCDPSession(page); await c.send('Performance.enable'); const m = async () => Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); const a = await m();
    const r = await page.evaluate(async () => {
      const para = 'Voici une **phrase** assez longue qui explique le `fonctionnement` du modèle, avec un [lien](https://exemple.fr) et des mots.\n\n- premier point\n- second point\n\n```js\nconst a = 1;\nfunction f() { return a; }\n```\n\n## Titre\n\n'; let full = ''; while (full.split(/\s+/).length < 6000) full += para;
      const words = full.split(/(?<= )/), slow = []; window.__calls.length = 0; const n = 12; let i = 0, last = performance.now(); await new Promise((ok) => { (function f(t) { slow.push(t - last); last = t; if (i >= words.length) return ok(); window.__emit('chat', { convId: 'p', tok: words.slice(i, i + n).join('') }); i += n; requestAnimationFrame(f); })(last); });
      slow.sort((x, y) => x - y); return { frames: slow.length, p50: Math.round(slow[slow.length >> 1]), p95: Math.round(slow[Math.floor(slow.length * 0.95)]), bounds: window.__calls.filter((x) => x[0] === 'web_bounds').length, text: document.querySelector('#msgs').textContent.length };
    }); const b = await m();
    out.stream = { ...r, busySeconds: +(b.TaskDuration - a.TaskDuration).toFixed(2), scriptSeconds: +(b.ScriptDuration - a.ScriptDuration).toFixed(2) }; await close();
  }
  await done(); console.log(JSON.stringify(out));
})().catch((e) => { console.error(e); process.exit(1); });
