// Fabro — Ctrl K: one field for everything. Ask, open a conversation, a page, a setting, switch model, do a sum.
// Titles and actions answer at once; the text of past conversations arrives a moment later (full-text search).
/* global fabro */
window.FabroSpot = (() => {
  const U = () => window.FabroUI.api, A = () => (document.documentElement.dataset.theme === 'dark');
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let el = null, back = null, list = [], sel = 0, timer = 0, turn = 0, prev = null, settings = null;

  // ── small calculator: + - * / ^ % ( ) and decimal commas. A parser, never eval. ──
  function calc(src) {
    const s = src.replace(/\s+/g, '').replace(/,/g, '.').replace(/[×x]/g, '*').replace(/÷/g, '/'); if (!/\d/.test(s) || !/[-+*/^%(]/.test(s.slice(1)) || !/^[\d.+\-*/^%()]+$/.test(s)) return null;
    let i = 0; const peek = () => s[i];
    const expr = () => { let v = term(); while (peek() === '+' || peek() === '-') v = s[i++] === '+' ? v + term() : v - term(); return v; };
    const term = () => { let v = fac(); while (peek() === '*' || peek() === '/') v = s[i++] === '*' ? v * fac() : v / fac(); return v; };
    const fac = () => { if (peek() === '-') { i++; return -fac(); } if (peek() === '+') { i++; return fac(); } let v = post(); if (peek() === '^') { i++; v = v ** fac(); } return v; };
    const post = () => { let v; if (peek() === '(') { i++; v = expr(); if (s[i++] !== ')') throw 0; } else { const m = /^\d*\.?\d+|^\d+\.?/.exec(s.slice(i)); if (!m) throw 0; i += m[0].length; v = +m[0]; } while (peek() === '%') { i++; v /= 100; } return v; };
    try { const v = expr(); return i === s.length && Number.isFinite(v) ? +v.toPrecision(12) : null; } catch { return null; }
  }


  const page = (tab, label) => () => { window.FabroSettings.open(tab, label); window.FabroUI.go('settings'); };
  function actions() {
    const u = U(), S = u.S, go = (v) => () => window.FabroUI.go(v);
    const mode = (m) => () => { S.mode = m; if (S.view !== 'chat') u.newChat(); else u.renderView(); };
    return [
      { t: 'Nouveau chat', i: 'edit', k: u.key('N'), run: () => u.newChat() },
      { t: 'Chat éphémère', i: 'eyeOff', w: 'prive incognito secret', run: () => { u.newChat(); S.ephemeral = true; u.render(); } },
      { t: 'Agent Basic', i: 'agent', w: 'recherche approfondie', run: mode('basic') }, { t: 'Agent Ultra', i: 'sparkle', w: 'rapport long travail', run: mode('ultra') },
      { t: 'Tous les chats', i: 'chat', run: go('chats') }, { t: 'Projets', i: 'folder', run: go('projects') }, { t: 'Artefacts', i: 'layers', w: 'documents pages', run: go('artifacts') },
      { t: 'Changer de modèle', i: 'cpu', run: () => u.modelMenu() },
      { t: A() ? 'Passer en clair' : 'Passer en sombre', i: A() ? 'sun' : 'moon', w: 'theme apparence couleur', run: () => { localStorage.setItem('fabro.theme', A() ? 'light' : 'dark'); u.applyTheme(); u.render(); } },
      { t: 'Afficher ou masquer la barre', i: 'panel', k: u.key('B'), run: () => u.setSb(S.sb === 'hidden' ? 'full' : 'hidden') },
      { t: 'Panneau d\'aperçu et navigateur', i: 'globe', w: 'web internet', run: () => window.FabroPeek && window.FabroPeek.toggle() },
      { t: 'Réglages', i: 'settings', k: u.key(','), run: go('settings') },
      ...(window.FabroSettings.nav ? window.FabroSettings.nav() : []).map(([k, i, l]) => ({ t: l, s: 'Réglages', i, w: 'reglages', run: page(k) })),
    ];
  }
  const score = (hay, q) => { const h = norm(hay); if (!q) return 1; if (h.startsWith(q)) return 4; if (h.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 3; if (h.includes(q)) return 2; return q.split(/\s+/).every((w) => h.includes(w)) ? 1 : 0; };
  const best = (l, q, n) => l.map((x) => [x, score(x.t + ' ' + (x.w || ''), q)]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]).slice(0, n).map((x) => x[0]);

  function groups(raw, found) {
    const u = U(), S = u.S, q = norm(raw.trim()), out = [];
    const v = q ? calc(raw) : null;
    if (v !== null) out.push(['Calcul', [{ t: v.toLocaleString('fr-FR', { maximumFractionDigits: 10 }), s: raw.trim() + ' =', i: 'check', k: 'Copier', run: () => { navigator.clipboard.writeText(String(v)); u.notice('Copié.'); } }]]);
    const convs = best(S.convs.map((c) => ({ id: c.id, t: c.title || 'Sans titre', i: 'chat', run: () => u.openConv(c.id) })), q, q ? 5 : 4);
    if (!q) { out.push(['Récents', convs]); out.push(['Actions', actions().slice(0, 5)]); return out; }
    const acts = best(actions(), q, 5), models = best(S.presets.models.map((m) => ({ t: m.name, s: m.base, w: m.base, img: `ui/models/${m.key}.png`, run: () => { S.model = m.key; u.save(); u.render(); u.notice(m.name + ' répondra à tes prochains messages.'); } })), q, 3);
    const sets = settings ? best(settings, q, 4).filter((x) => !acts.some((a) => a.t === x.t)) : [];
    if (acts.length) out.push(['Actions', acts]); if (convs.length) out.push(['Conversations', convs]); if (models.length) out.push(['Modèles', models]); if (sets.length) out.push(['Réglages', sets]);
    const more = (found || []).filter((r) => !convs.some((c) => c.id === r.id)).slice(0, 5);
    if (more.length) out.push(['Dans tes conversations', more.map((r) => ({ t: r.title || 'Sans titre', html: u.esc(r.snippet || '').replace(/\[\[/g, '<mark>').replace(/\]\]/g, '</mark>'), i: 'search', run: () => u.openConv(r.id) }))]);
    if (v === null) out.push(['Demander', [{ t: raw.trim(), i: 'send', s: 'Nouveau chat', k: '↵', run: () => { u.newChat(); setTimeout(() => { const ta = document.querySelector('#input'); ta.value = raw.trim(); ta.dispatchEvent(new Event('input')); document.querySelector('#send').click(); }, 30); } }]]);
    return out;
  }
  function draw(found) {
    const u = U(), box = el.querySelector('.spot-l'), g = groups(el.querySelector('input').value, found); list = g.flatMap((x) => x[1]); sel = Math.min(sel, list.length - 1); if (sel < 0) sel = 0; let n = 0;
    box.innerHTML = g.map(([t, l]) => `<h6>${t}</h6>` + l.map((x) => `<button data-n="${n++}"><span class="g">${x.img ? `<img src="${x.img}" alt="">` : u.icon(x.i === 'send' ? 'up' : x.i) || u.icon('chat')}</span><span class="x">${u.esc(x.t)}${x.html ? `<small>${x.html}</small>` : x.s ? `<small>${u.esc(x.s)}</small>` : ''}</span>${x.k ? `<span class="k">${u.esc(x.k)}</span>` : ''}</button>`).join('')).join('');
    mark();
  }
  function mark(scroll) { el.querySelectorAll('.spot-l button').forEach((b, i) => { b.classList.toggle('sel', i === sel); if (i === sel && scroll) b.scrollIntoView({ block: 'nearest' }); }); }
  function run(i) { const x = list[i]; if (!x) return; close(); x.run(); }
  function close() { if (!el) return; const e = el; el = null; clearTimeout(timer); back.remove(); if (window.Glass.calm()) e.remove(); else e.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.97)' }], { duration: 130, fill: 'forwards' }).onfinish = () => e.remove(); if (prev && prev.isConnected) prev.focus(); }
  function open() {
    if (el) return; prev = document.activeElement; const win = document.querySelector('.win'); if (!win) return;
    win.querySelectorAll('.pop').forEach((p) => p.remove());
    back = document.createElement('div'); back.className = 'spot-back'; back.onpointerdown = (e) => { e.preventDefault(); close(); };
    el = document.createElement('div'); el.className = 'spot'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Recherche');
    el.innerHTML = `<div class="spot-in">${U().icon('search')}<input placeholder="Chercher, ouvrir, calculer ou demander" spellcheck="false" autocomplete="off"></div><div class="spot-l"></div>`; win.append(back, el);
    const inp = el.querySelector('input'); sel = 0; draw(); inp.focus(); window.Glass.scan();
    if (!settings && window.FabroSettings.index) window.FabroSettings.index().then((l) => { settings = l.map((x) => ({ t: x.label, s: x.page, i: x.icon, w: x.help, run: page(x.tab, x.label) })); if (el && inp.value) draw(); }).catch(() => {});
    inp.oninput = () => { sel = 0; draw(); clearTimeout(timer); const t = ++turn, q = inp.value.trim(); if (q.length > 2) timer = setTimeout(async () => { const r = await fabro.invoke('conv:search', q).catch(() => []); if (el && t === turn) draw(r); }, 140); };
    el.onkeydown = (e) => { if (e.key === 'ArrowDown') sel = (sel + 1) % list.length; else if (e.key === 'ArrowUp') sel = (sel - 1 + list.length) % list.length; else if (e.key === 'Enter') { e.preventDefault(); return run(sel); } else if (e.key === 'Escape') { e.stopPropagation(); return close(); } else return; e.preventDefault(); mark(true); };
    el.onpointermove = (e) => { const b = e.target.closest('[data-n]'); if (b && +b.dataset.n !== sel) { sel = +b.dataset.n; mark(); } }; el.onclick = (e) => { const b = e.target.closest('[data-n]'); if (b) run(+b.dataset.n); };
  }
  return { open, close, toggle: () => (el ? close() : open()), calc };
})();
