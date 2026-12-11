// Chat mode with one web search, then the Debug panel.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(400); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(500); } };
  try {
    await wait(1500); document.querySelectorAll('.scrim').forEach((x) => x.remove());
    FabroUI.state().settings.debug = true;
    $('[data-act="model-menu"]').click(); await wait(300);
    [...document.querySelectorAll('[data-pick^="x:"]')].find((x) => /qwen/i.test(x.textContent)).click(); await wait(300);
    $('#input').value = 'Quelle est la météo à Paris aujourd\'hui ?'; $('#send').click();
    await until(() => $('[data-act="debug"]'), 600000); await wait(500);
    await shot('chat-search');
    $('[data-act="debug"]').click(); await wait(600); await shot('debug');
  } catch (e) { console.error(e); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
