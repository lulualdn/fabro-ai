// Other local models: a GGUF from LM Studio shows up in the menu and in Mes modèles, and answers in chat.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(400); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms = 120000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(500); } };
  try {
    await wait(1500);
    $('[data-act="model-menu"]').click(); await wait(300); await shot('others-menu');
    const b = document.querySelector('[data-pick^="x:"]'); if (!b) throw new Error('no other model in menu');
    b.click(); await wait(300);
    $('#input').value = 'Say hello in one short sentence.'; $('#send').click();
    await until(() => !document.querySelector('[data-act="stop"]') && document.querySelectorAll('#msgs .msg:not(.user) .md').length, 120000); await wait(800);
    await shot('others-answer');
  } catch (e) { console.error(e); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
