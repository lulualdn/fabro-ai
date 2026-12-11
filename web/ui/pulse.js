// Fabro — indicateur pixelisé autour de l'icône du modèle qui répond.
//   chargement : les pixels du cadre s'allument un à un (le cadre se remplit, puis recommence)
//   réflexion / recherche : deux pixels font le tour lentement
//   écriture : une traînée fait le tour, d'autant plus vite que le modèle écrit vite (tok/s mesurés en direct)
//   fin : le cadre s'éteint
// One canvas per answer, drawn only while something happens (no cost when idle). Animations off → static frame.
(() => {
  const CELL = 3, STEP = 4, SIDE = 8;           // 8 pixels per side, 32 px box around a 20 px icon
  const BOX = STEP * SIDE;
  const ring = [];                               // perimeter cells, clockwise from top-left
  for (let i = 0; i < SIDE; i++) ring.push([i, 0]);
  for (let i = 1; i < SIDE; i++) ring.push([SIDE - 1, i]);
  for (let i = SIDE - 2; i >= 0; i--) ring.push([i, SIDE - 1]);
  for (let i = SIDE - 2; i > 0; i--) ring.push([0, i]);
  const N = ring.length;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#bf5b30';

  let cur = null; // { cv, ctx, state, pos, t0, last, toks: [timestamps], raf, label }

  function attach(host, label) {
    stop(true);
    if (!host) return;
    host.classList.add('pulse-host');
    const cv = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    cv.width = cv.height = BOX * dpr; cv.className = 'pulse'; cv.style.width = cv.style.height = BOX + 'px';
    host.appendChild(cv);
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    cur = { cv, ctx, state: 'loading', pos: 0, fill: 0, t0: performance.now(), last: performance.now(), toks: [], raf: 0, label, rate: 0 };
    loop();
  }
  function set(state) { if (!cur) return; if (cur.state !== state) { cur.state = state; cur.t0 = performance.now(); } if (!cur.raf) loop(); }
  // One call per token chunk from the engine (about one token each).
  function tok(n = 1) {
    if (!cur) return;
    const t = performance.now(); for (let i = 0; i < n; i++) cur.toks.push(t);
    if (cur.state !== 'writing') set('writing');
  }
  function rate() {
    if (!cur) return 0;
    const t = performance.now(); while (cur.toks.length && t - cur.toks[0] > 1500) cur.toks.shift();
    return cur.toks.length / 1.5;
  }
  function stop(now) {
    if (!cur) return;
    const c = cur; cur = null;
    if (c.raf) cancelAnimationFrame(c.raf);
    if (now) { c.cv.remove(); return; }
    c.cv.classList.add('out'); setTimeout(() => c.cv.remove(), 400);
  }

  function draw(lit) { // lit: array of alpha per ring cell
    const { ctx } = cur; ctx.clearRect(0, 0, BOX, BOX);
    const acc = css('--accent'), dim = css('--border-strong');
    for (let i = 0; i < N; i++) {
      const [x, y] = ring[i], a = lit[i];
      ctx.fillStyle = dim; ctx.globalAlpha = 0.5;
      ctx.fillRect(x * STEP, y * STEP, CELL, CELL);
      if (a > 0) { ctx.globalAlpha = a; ctx.fillStyle = acc; ctx.fillRect(x * STEP, y * STEP, CELL, CELL); }
    }
    ctx.globalAlpha = 1;
  }
  function loop() {
    if (!cur) return;
    const c = cur, t = performance.now(), dt = Math.min(100, t - c.last); c.last = t;
    const still = document.documentElement.dataset.motion === 'off';
    const lit = new Array(N).fill(0);
    if (c.state === 'loading') {
      // fills one pixel every 90 ms, then starts again
      const k = Math.floor((t - c.t0) / 90) % (N + 6);
      for (let i = 0; i < Math.min(k, N); i++) lit[i] = 0.55;
      if (still) lit.fill(0.3);
    } else if (c.state === 'thinking') {
      c.pos = (c.pos + dt / 140) % N;
      const p = Math.floor(c.pos); lit[p] = 0.9; lit[(p + N / 2) % N | 0] = 0.9;
      if (still) { lit.fill(0); lit[0] = lit[N / 2 | 0] = 0.9; }
    } else if (c.state === 'writing') {
      c.rate = c.rate * 0.85 + rate() * 0.15;
      // speed: 1 lap / 2.4 s at 5 tok/s … 1 lap / 0.5 s at 80 tok/s; trail length grows with the speed
      const lapsPerSec = Math.min(2, 0.35 + c.rate / 45);
      c.pos = (c.pos + dt / 1000 * lapsPerSec * N) % N;
      const trail = Math.round(4 + Math.min(10, c.rate / 6));
      for (let i = 0; i < trail; i++) lit[(Math.floor(c.pos) - i + N) % N] = 1 - i / trail;
      if (still) { const k = Math.round(Math.min(1, c.rate / 60) * N); for (let i = 0; i < k; i++) lit[i] = 0.8; }
      if (c.label) { const r = Math.round(c.rate); c.label.textContent = r ? `${r} tok/s` : ''; }
    }
    draw(lit);
    c.raf = still && c.state !== 'writing' ? 0 : requestAnimationFrame(loop);
  }
  window.FabroPulse = { attach, set, tok, stop, rate: () => (cur ? Math.round(cur.rate) : 0) };
})();
