(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(600); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const log = (m) => fabro.tauri.core.invoke('ui_shot', { name: 'log:' + String(m).slice(0, 500) }).catch(() => {});
  await wait(2000); document.querySelectorAll('.scrim').forEach((x) => x.remove());
  window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true })); await wait(1200);
  document.querySelector('.set nav [data-tab="mcp"]').click(); await wait(1500);
  document.querySelector('[data-x="mcp-cat-add"][data-id="deepwiki"]').click();
  for (let i = 0; i < 40; i++) { await wait(500); const l = await fabro.invoke('mcp:list'); const d = l.find((x) => x.id === 'deepwiki'); if (d && d.status) { log('deepwiki ' + d.status + ' outils=' + d.tools + ' ' + (d.error || '')); break; } }
  document.querySelector('.set nav [data-tab="mcp"]').click(); await wait(1500);
  await shot('mcp-catalogue');
  document.querySelector('#sbody').scrollTop = 600; await shot('mcp-catalogue-2');
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
