// Settings › Mes modèles: other local models and the Hugging Face search.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(400); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const $ = (s) => document.querySelector(s);
  try {
    await wait(1500); document.querySelectorAll('.fr, .dlg').forEach((x) => x.remove());
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true, bubbles: true })); await wait(500);
    document.querySelector('[data-tab="models"]').click(); await wait(1200);
    $('#hfq').value = 'qwen3 0.6b'; $('[data-act="hf"]').click(); await wait(5000);
    document.querySelector('#hfres').scrollIntoView(); await shot('hf-search');
  } catch (e) { console.error(e); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
