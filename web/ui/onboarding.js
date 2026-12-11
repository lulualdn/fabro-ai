// Fabro — accueil du premier lancement : prénom, apparence, puis (après le réglage automatique) les trois modes,
// les artefacts et la mémoire en trois écrans courts. Tout se passe en local ; « Passer » est toujours possible.
/* global fabro */
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // Before the bench: name + look. Resolves when the user goes on.
  function before(C) {
    return new Promise((done) => {
      const sc = document.createElement('div'); sc.className = 'scrim picker';
      const theme = localStorage.getItem('fabro.theme') || 'auto';
      sc.innerHTML = `<div class="dialog fr ob"><div class="hd"><img src="ui/logo.png" style="width:36px;height:36px" alt=""><h3>Bienvenue dans Fabro</h3></div>
        <p>Une IA qui tourne sur ton ordinateur. Tes chats restent ici.</p>
        <label class="ob-f">Comment je t'appelle ?<input id="ob-name" maxlength="40" placeholder="Ton prénom" value="${esc((C.S.settings.profile || {}).name || '')}"></label>
        <div class="ob-f">Apparence<div class="ob-seg">${[['light', 'Clair'], ['dark', 'Sombre'], ['auto', 'Comme le système']].map(([k, l]) => `<button class="${theme === k ? 'on' : ''}" data-th="${k}">${l}</button>`).join('')}</div></div>
        <div class="ob-dots"><i class="on"></i><i></i><i></i></div>
        <div class="actions"><button class="btn pri" data-next>Continuer</button></div></div>`;
      document.body.appendChild(sc);
      const name = sc.querySelector('#ob-name'); setTimeout(() => name.focus(), 50);
      sc.addEventListener('click', async (e) => {
        const th = e.target.closest('[data-th]');
        if (th) { localStorage.setItem('fabro.theme', th.dataset.th); sc.querySelectorAll('[data-th]').forEach((b) => b.classList.toggle('on', b === th)); C.applyTheme(); return; }
        if (e.target.closest('[data-next]')) {
          const n = name.value.trim();
          if (n) { const profile = { ...(C.S.settings.profile || {}), name: n }; C.S.settings.profile = profile; await fabro.invoke('settings:set', { profile }).catch(() => {}); }
          sc.remove(); done();
        }
      });
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') sc.querySelector('[data-next]').click(); });
    });
  }

  // After the bench and the model choice: what Fabro can do, in three short screens.
  const TOUR = [
    ['chat', 'Trois façons de demander', `<b>Chat</b> répond vite, comme un chatbot. <b>Agent</b> fait un plan, cherche sur le web, lit les pages et vérifie. <b>Agent Ultra</b> travaille longtemps, avec des sous-agents, et te prévient à la fin. Le mode se choisit dans la barre de chat.`],
    ['layers', 'Des documents, pas juste du texte', `Demande « fais-moi une fiche », « une présentation » ou « un tableau » : Fabro crée un artefact MyCahier que tu peux ouvrir, modifier, imprimer ou publier.`],
    ['brain', 'Il apprend à te connaître', `Fabro retient ce que tu lui dis de toi, par catégories. Tout est visible et modifiable dans Mon Fabro. Une conversation éphémère n'est jamais enregistrée.`],
  ];
  function tour(C) {
    if (localStorage.getItem('fabro.tour') === 'done') return;
    let k = 0;
    const sc = document.createElement('div'); sc.className = 'scrim picker';
    const paint = () => {
      const [ic, t, body] = TOUR[k];
      sc.innerHTML = `<div class="dialog fr ob"><div class="hd"><span class="ob-ic">${C.icon(ic) || ''}</span><h3>${t}</h3></div><p>${body}</p>
        <div class="ob-dots">${TOUR.map((_, i) => `<i class="${i === k ? 'on' : ''}"></i>`).join('')}</div>
        <div class="actions"><button class="btn" data-skip>Passer</button><button class="btn pri" data-next>${k === TOUR.length - 1 ? 'Commencer' : 'Suivant'}</button></div></div>`;
    };
    paint(); document.body.appendChild(sc);
    const end = () => { localStorage.setItem('fabro.tour', 'done'); sc.remove(); const i = document.getElementById('input'); if (i) i.focus(); };
    sc.addEventListener('click', (e) => {
      if (e.target.closest('[data-skip]')) return end();
      if (e.target.closest('[data-next]')) { if (++k >= TOUR.length) return end(); paint(); }
    });
  }
  window.FabroOnboarding = { before, tour };
})();
