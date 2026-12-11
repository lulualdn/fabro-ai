// Real chat: installs Fabro Chaton from the UI, then asks a question and captures the streamed answer.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(400); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms = 600000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(500); } };
  try {
    await wait(1200);
    $('[data-act="model-menu"]').click(); await wait(200); $('[data-pick="chaton"]').click();
    $('#input').value = 'Bonjour ! Explique-moi en trois phrases ce qu\'est un volcan.'; $('#send').click();
    await wait(1500);
    if ($('#install-chaton')) {
      await shot('needs-install');
      let installed = false; fabro.on('dl', (d) => { if (d.status === 'done' || d.status === 'verified') installed = true; });
      $('#install-chaton .btn').click(); await wait(3000); await shot('downloading');
      await until(() => installed); await wait(1500);
      $('#send').click();
    }
    await until(() => document.querySelectorAll('#msgs .msg:not(.user) .md').length && document.querySelector('#msgs .msg:not(.user):last-child .md').textContent.length > 60, 300000);
    await shot('streaming');
    await until(() => !document.querySelector('[data-act="stop"]'), 300000); await wait(500);
    await shot('answer');
  } catch (e) { console.error(e); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
