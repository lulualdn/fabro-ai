// The interface in Chromium (engine of WebView2) on invented data: layout, menus, Spotlight, settings search, drafts, glass levels.
// Usage: node scripts/ui-glass-test.js [folder for pictures]
const web = require('./lib/web-ui.js'), { done } = web; const fs = require('fs'); const OUT = process.argv[2]; if (OUT) fs.mkdirSync(OUT, { recursive: true });
let bad = 0; const ok = (n, c, x = '') => { console.log(`${c ? 'ok  ' : 'FAIL'} ${n}${c ? '' : ' — ' + JSON.stringify(x)}`); if (!c) bad++; };
const T = 420;
// This machine draws with the processor: say it has a real driver, as on a user's PC, to exercise the lens.
const open = (o) => web.open({ ...o, storage: { 'fabro.glassSw': '0NVIDIA GeForce RTX 3060', ...(o.storage || {}) } });
async function flow(theme) {
  const { page, errors, close } = await open({ theme, fake: { long: true, many: true } }); const $ = (s) => page.locator(s); const shot = async (n) => { if (OUT) await page.screenshot({ path: `${OUT}/${n}-${theme}.png` }); };
  const calls = (op) => page.evaluate((o) => window.__calls.filter((c) => c[0] === o), op); const wait = (ms) => page.waitForTimeout(ms);
  await wait(700); await shot('1-home');
  ok('verre complet sur une carte dédiée', await page.evaluate(() => document.documentElement.dataset.glass) === 'full');
  ok('lentille posée sur la barre de chat', await page.evaluate(() => /url\(/.test(getComputedStyle(document.querySelector('.composer')).backdropFilter)));
  ok('rien ne dépasse en largeur', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.side').getBoundingClientRect().right < document.querySelector('.composer').getBoundingClientRect().left));
  { const t = await $('.convs .sec-h').allTextContents(), order = ['Épinglés', 'Aujourd\'hui', 'Hier', '7 derniers jours', '30 derniers jours', 'Plus ancien'].filter((x) => t.includes(x)); ok('titres groupés par date', t[0] === 'Épinglés' && t.length >= 4 && t.join() === order.join(), t); }
  // conversation, content under the controls
  await $('.side [data-conv=c1]').click(); await wait(T); await page.evaluate(() => { document.querySelector('#scroll').scrollTop = 400; }); await wait(300); await shot('2-chat');
  ok('le texte passe sous la barre de chat', await page.evaluate(() => { const s = document.querySelector('#scroll').getBoundingClientRect(), d = document.querySelector('.dock .composer').getBoundingClientRect(); return s.bottom > d.bottom && s.top < 5; }));
  ok('bouton « aller en bas » affiché', await page.evaluate(() => document.querySelector('.down-btn').classList.contains('show')));
  await $('.down-btn').click(); await wait(900); ok('… et il descend tout en bas', await page.evaluate(() => { const s = document.querySelector('#scroll'); return s.scrollHeight - s.scrollTop - s.clientHeight < 4; }));
  ok('le dernier message n\'est pas caché par la barre', await page.evaluate(() => [...document.querySelectorAll('#msgs .msg')].pop().getBoundingClientRect().bottom <= document.querySelector('.dock .composer').getBoundingClientRect().top + 2));
  // menus
  await $('.dock [data-act=model-menu]').click(); await wait(T); await shot('3-menu'); ok('menu des modèles', await $('.pop .mi[data-pick]').count() >= 4);
  await page.keyboard.press('ArrowDown'); ok('flèches dans un menu', await page.evaluate(() => document.activeElement.classList.contains('mi')));
  await $('.dock [data-act=model-menu]').click(); await wait(250); ok('un second clic ferme le menu', await $('.pop').count() === 0);
  await $('.side [data-conv=c2]').click({ button: 'right' }); await wait(T); await shot('4-contexte'); ok('clic droit sur une conversation', await $('.pop.ctx [data-c=rename]').count() === 1);
  await $('.pop.ctx [data-c=rename]').click(); await page.keyboard.type('Trajet du matin'); await page.keyboard.press('Enter'); await wait(250);
  ok('renommage sur place', (await calls('conv:rename')).some((c) => c[2] === 'Trajet du matin') && await $('.side [data-conv=c2] .t').textContent() === 'Trajet du matin');
  await $('.side [data-conv=c3]').click({ button: 'right' }); await $('.pop.ctx [data-c=pin]').click(); await wait(250); ok('épingler', (await calls('conv:pin')).length === 1 && await page.evaluate(() => document.querySelectorAll('.convs .conv')[1].dataset.conv === 'c3' || document.querySelectorAll('.convs .conv')[0].dataset.conv === 'c3'));
  await $('.side [data-conv=c4]').click({ button: 'right' }); await $('.pop.ctx [data-c=delete]').click(); await wait(250); ok('supprimée de la liste', await $('.side [data-conv=c4]').count() === 0);
  await $('.refuse .btn').click(); await wait(200); ok('« Annuler » la ramène, rien d\'effacé', await $('.side [data-conv=c4]').count() === 1 && !(await calls('conv:delete')).length);
  // Spotlight
  await page.keyboard.press('Control+k'); await wait(T); await shot('5-spotlight'); await page.keyboard.type('12,5 * (3+1)'); await wait(100); ok('calcul', (await $('.spot-l').textContent()).includes('50'));
  await $('.spot input').fill('modèle'); await wait(420); await shot('6-spotlight-recherche'); ok('recherche dans le texte des chats', (await $('.spot-l').textContent()).includes('la taille du modèle'));
  await $('.spot input').fill('epingles animations'); await $('.spot input').fill('animations'); await wait(2200); ok('un réglage se trouve par son nom', (await $('.spot-l').textContent()).includes('Animations'), await $('.spot-l').textContent());
  await page.keyboard.press('Escape'); await wait(200); ok('Échap ferme Spotlight', await $('.spot').count() === 0);
  // drafts
  await $('#input').fill('brouillon en cours'); await $('.side [data-conv=c5]').click(); await wait(200); ok('barre vide dans un autre chat', await $('#input').inputValue() === ''); await $('.side [data-conv=c1]').click(); await wait(200); ok('brouillon retrouvé', await $('#input').inputValue() === 'brouillon en cours'); await $('#input').fill('');
  // sidebar
  await page.keyboard.press('Control+b'); await wait(600); await shot('7-sans-barre'); ok('barre masquée', await page.evaluate(() => document.querySelector('.side').getBoundingClientRect().right <= 0)); await page.keyboard.press('Control+b'); await wait(500);
  // sending: the bar glides, the answer streams, only the last message is rebuilt
  await page.keyboard.press('Control+n'); await wait(300); await $('#input').fill('Bonjour'); await page.keyboard.press('Enter'); await wait(350); const mark = await page.evaluate(() => { const u = document.querySelector('.msg.user'); u.__same = true; return document.querySelector('.win').hasAttribute('data-gen'); }); ok('verre allégé pendant la réponse', mark);
  await $('#input').fill('question suivante'); await page.waitForFunction(() => !document.querySelector('.win').hasAttribute('data-gen'), null, { timeout: 8000 }); await wait(150);
  ok('le texte tapé pendant la réponse reste', await $('#input').inputValue() === 'question suivante'); ok('les messages précédents ne sont pas reconstruits', await page.evaluate(() => document.querySelector('.msg.user').__same === true)); ok('réponse complète', (await $('#msgs').textContent()).includes('Garde au moins 4 Go'));
  // settings
  await page.keyboard.press('Control+,'); await wait(700); await shot('8-reglages'); await $('#set-q').fill('verre'); await page.waitForSelector('.set-nav .hit', { timeout: 20000 }); await shot('9-recherche-reglage'); await page.keyboard.press('Enter'); await wait(500);
  ok('la recherche ouvre la bonne page et montre la ligne', await page.evaluate(() => { const l = document.querySelector('.sbody .li.flash'); return !!l && l.textContent.includes('Effet de verre'); })); await shot('10-apparence');
  await page.selectOption('[data-k=glass]', 'off'); await wait(300); ok('verre coupé : aucun flou', await page.evaluate(() => [...document.querySelectorAll('.side,.cap')].every((e) => getComputedStyle(e).backdropFilter === 'none'))); await shot('11-sans-verre'); await page.selectOption('[data-k=glass]', 'auto');
  await page.selectOption('[data-k=winButtons]', 'mac'); await wait(200); ok('boutons façon Mac à gauche', await $('.side .lights').count() === 1 && await $('.tb-r .wctl').count() === 0);
  for (const v of ['chats', 'projects', 'artifacts', 'mods']) { await page.evaluate((x) => window.FabroUI.go(x), v); await wait(350); await shot('12-' + v); }
  await page.evaluate(() => { window.FabroUI.go('home'); window.FabroPeek.toggle(); }); await wait(700); await shot('13-panneau'); ok('panneau ouvert sans recouvrir', await page.evaluate(() => { const c = document.querySelector('.composer').getBoundingClientRect(), p = document.querySelector('.peek').getBoundingClientRect(); return c.right <= p.left && p.right <= innerWidth && p.top > 40; }));
  ok(`aucune erreur (${theme})`, !errors.length, errors); await close();
}
async function levels() {
  const lvl = async (o, n, want) => { const { page, close } = await open(o); await page.waitForTimeout(150); const g = await page.evaluate(() => document.documentElement.dataset.glass); ok(n, g === want, g); await close(); };
  await lvl({ fake: { specs: { gpus: [], cpu: { name: 'x', threads: 4 } } } }, 'sans carte graphique : pas de verre', 'off');
  await lvl({ fake: { specs: { gpus: [{ name: 'Intel UHD Graphics 620', vendor: 'intel', vramGB: 1 }] } }, storage: { 'fabro.glassSw': '0Intel UHD Graphics 620' } }, 'puce Intel : flou simple', 'soft');
  await lvl({ storage: { 'fabro.glassSw': '0NVIDIA GeForce RTX 3060' }, ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)' }, 'WebKit : flou simple', 'soft');
}
(async () => {
  await Promise.all([flow('light'), flow('dark')]); await levels(); await done(); console.log(bad ? `\n${bad} échec(s)` : '\ntout passe'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
