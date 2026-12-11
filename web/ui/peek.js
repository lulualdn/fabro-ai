// Fabro — panneau de droite : aperçu des artefacts et navigateur (celui que l'IA pilote en mode Agent).
// La page web est une vraie vue native posée sur le panneau (commande web_bounds) ; elle se cache quand un menu
// ou une fenêtre de dialogue passe par-dessus, puisqu'une vue native reste toujours au premier plan.
(() => {
  const T = () => fabro.tauri;
  const st = { open: false, tab: 'apercu', url: '', loading: false, hasArt: false, hasWeb: false, w: +(localStorage.getItem('fabro.peekW') || 460), full: false };
  const el = document.createElement('aside'); el.className = 'peek';
  el.innerHTML = `<div class="pk-h"><div class="pk-tabs"><button data-pk="apercu">Aperçu</button><button data-pk="web">Navigateur</button></div>
    <div class="pk-nav"><button class="ib" data-pkgo="back" title="Retour">‹</button><button class="ib" data-pkgo="forward" title="Suivant">›</button><button class="ib" data-pkgo="reload" title="Recharger">↻</button>
    <input class="pk-url" spellcheck="false" placeholder="Adresse"><button class="ib" data-pkact="ext" title="Ouvrir dans mon navigateur">↗</button></div>
    <span class="sp"></span><button class="ib" data-pkact="full" title="Agrandir">⤢</button><button class="ib" data-pkact="close" title="Fermer le panneau">×</button></div>
    <div class="pk-body"><div class="pk-art"></div><div class="pk-web"><div class="pk-empty">L'IA ouvre ici les pages qu'elle consulte en mode Agent. Tu peux aussi taper une adresse.</div></div></div>
    <div class="pk-grip" title="Glisser pour redimensionner"></div>`;
  const $ = (s) => el.querySelector(s);
  const win = () => document.querySelector('.win');

  function paint() {
    const w = win(); if (!w) return;
    if (el.parentNode !== w) w.appendChild(el);
    w.classList.toggle('peek-on', st.open); w.classList.toggle('peek-full', st.open && st.full);
    w.style.setProperty('--peek-w', st.w + 'px');
    el.dataset.tab = st.tab;
    el.querySelectorAll('[data-pk]').forEach((b) => b.classList.toggle('on', b.dataset.pk === st.tab));
    if (document.activeElement !== $('.pk-url')) $('.pk-url').value = st.url;
    el.classList.toggle('loading', st.loading);
    place();
  }
  // Où poser la vue native : la zone du corps du panneau, en coordonnées logiques (zoom de l'interface compris).
  let raf = 0;
  function place() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const covered = !!document.querySelector('.scrim, .pop, .art-over:not(.in-peek), .upd-modal');
      const show = st.open && st.tab === 'web' && st.hasWeb && !covered && el.isConnected;
      const r = $('.pk-body').getBoundingClientRect(), z = parseFloat(document.documentElement.style.zoom) || 1;
      T().core.invoke('web_bounds', { x: r.left * z, y: r.top * z, w: r.width * z, h: r.height * z, show }).catch(() => {});
    });
  }
  new ResizeObserver(place).observe($('.pk-body'));
  addEventListener('resize', place);
  new MutationObserver(place).observe(document.body, { childList: true, subtree: true });

  el.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.pk) { st.tab = t.dataset.pk; return paint(); }
    if (t.dataset.pkgo) return T().core.invoke('web_go', { dir: t.dataset.pkgo }).catch(() => {});
    const a = t.dataset.pkact;
    if (a === 'close') return api.close();
    if (a === 'full') { st.full = !st.full; return paint(); }
    if (a === 'ext' && st.url) T().core.invoke('open_external', { url: st.url }).catch(() => {});
  });
  $('.pk-url').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return; let u = e.target.value.trim(); if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = /\s/.test(u) || !/\./.test(u) ? 'https://duckduckgo.com/?q=' + encodeURIComponent(u) : 'https://' + u;
    api.web(u);
  });
  // Redimensionner : le bord gauche du panneau.
  $('.pk-grip').addEventListener('pointerdown', (e) => {
    const x0 = e.clientX, w0 = st.w; e.target.setPointerCapture(e.pointerId);
    const mv = (ev) => { st.w = Math.max(320, Math.min(innerWidth - 520, w0 + (x0 - ev.clientX))); paint(); };
    const up = () => { e.target.removeEventListener('pointermove', mv); localStorage.setItem('fabro.peekW', st.w); };
    e.target.addEventListener('pointermove', mv); e.target.addEventListener('pointerup', up, { once: true });
  });

  // Événements de la vue native (Rust).
  const ready = () => { if (!T() || !T().event) return setTimeout(ready, 200);
    T().event.listen('web:open', (e) => { st.hasWeb = true; st.url = e.payload.url; st.open = true; st.tab = 'web'; paint(); });
    T().event.listen('web:state', (e) => { if (/^about:/.test(e.payload.url)) return; st.url = e.payload.url; st.loading = e.payload.loading; paint(); });
    T().event.listen('web:closed', () => { st.hasWeb = false; paint(); });
  };
  ready();

  const api = {
    attach: paint,
    isOpen: () => st.open,
    art(node) { const box = $('.pk-art'); box.innerHTML = ''; node.classList.add('in-peek'); box.appendChild(node); st.hasArt = true; st.open = true; st.tab = 'apercu'; paint(); },
    web(url) { st.open = true; st.tab = 'web'; st.hasWeb = true; st.url = url; paint(); return T().core.invoke('web_nav', { url }).catch((err) => window.FabroUI && window.FabroUI.notice && window.FabroUI.notice('Lien : ' + err)); },
    toggle() { st.open = !st.open; paint(); },
    close() { st.open = false; st.full = false; paint(); },
  };
  window.FabroPeek = api;
})();
