// v4 design check (0.9): accueil clair/sombre, modèle Guépard, réglages modèles.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(600); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const click = (s) => document.querySelector(s) && document.querySelector(s).click();
  await wait(2000); document.querySelectorAll('.scrim').forEach((x) => x.remove()); await shot('home');
  click('[data-act="model-menu"]'); await wait(200); click('[data-pick="guepard"]'); await wait(600); await shot('home-guepard');
  document.documentElement.dataset.theme = 'dark'; await shot('home-dark'); document.documentElement.dataset.theme = 'light';
  window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true })); await wait(800);
  click('[data-sec="models"],[data-go="set:models"]'); await shot('settings');
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();
