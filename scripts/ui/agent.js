// Agent Basic end to end: plan → search → read → critique → sourced answer. Uses the first untested model found.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(400); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(1000); } };
  try {
    await wait(1500); document.querySelectorAll('.scrim').forEach((x) => x.remove());
    await fabro.invoke('settings:set', { agentAnyModel: true, debug: true }); FabroUI.state().settings.debug = true;
    $('[data-act="model-menu"]').click(); await wait(300);
    const b = [...document.querySelectorAll('[data-pick^="x:"]')].find((x) => /qwen/i.test(x.textContent)) || document.querySelector('[data-pick^="x:"]'); b.click(); await wait(300);
    $('[data-act="mode-menu"]').click(); await wait(300); $('[data-mode="basic"]').click(); await wait(300);
    $('#input').value = 'Quelle est la population actuelle de Canberra, et en quelle année la ville est-elle devenue capitale ?'; $('#send').click();
    await until(() => document.querySelector('[data-agent] .steps'), 600000); await wait(20000); await shot('agent-running');
    await until(() => !document.querySelector('[data-agent] [data-act="stop"]') && !document.querySelector('#send[data-act="stop"]'), 1500000); await wait(1500);
    document.querySelector('[data-agent] details').open = true; await shot('agent-done');
    const dbg = document.querySelector('[data-act="debug"]'); if (dbg) { dbg.click(); await wait(500); await shot('agent-debug'); }
  } catch (e) { console.error(e); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
