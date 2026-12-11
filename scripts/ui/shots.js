// Drives the real window for scripts/ui-shots.sh. Each step waits, then asks for a capture.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(500); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const click = (s) => document.querySelector(s).click();
  await wait(1500); await shot('home');
  click('[data-act="model-menu"]'); await shot('model-menu'); document.querySelector('.pop').remove();
  click('[data-act="acct"]'); await wait(300); await shot('acct'); document.querySelector('.pop').remove();
  click('[data-act="sb-rail"]'); await shot('rail');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true })); await shot('hidden');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true }));
  document.querySelector('[data-act="sb-full"]') && click('[data-act="sb-full"]');
  click('[data-act="model-menu"]'); await wait(200); document.querySelector('[data-pick="chaton"]').click();
  const ta = document.querySelector('#input'); ta.value = 'Crée-moi un tableur avec mes dépenses du mois.'; click('#send'); await wait(800); await shot('chaton-refus');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true })); await wait(800); await shot('settings');
  document.querySelector('[data-install="lion"]').click(); await wait(800); await shot('lion');
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
