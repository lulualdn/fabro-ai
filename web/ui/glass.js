// Fabro — Liquid Glass: picks the material, bends the light at the edges, runs the few animations CSS cannot do.
//   Glass.apply(settings, specs)  chooses html[data-glass] = full | soft | off
//   Glass.scan()                  gives every glass control a lens of its exact size (full only)
//   Glass.flip(el, fromRect)      moves an element from where it was (the chat bar gliding down)
//   Glass.pill(root)              slides the selected segment of a segmented control
window.Glass = (() => {
  const root = document.documentElement, NS = 'http://www.w3.org/2000/svg';
  const LENS = '.composer, .cap, .pop, .spot, .down-btn';
  const STEP = ['off', 'soft', 'full'];
  // The lens is an SVG filter used as a backdrop: only Chromium draws it (WebView2 on Windows). WebKit gets the blur.
  const canLens = /Chrom(e|ium)\//.test(navigator.userAgent) && CSS.supports('backdrop-filter', 'url(#a) blur(1px)');
  const calm = () => /^(off|calm)$/.test(root.dataset.motion || '') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const level = () => root.dataset.glass || 'soft';

  // ── level ──
  // Without a real graphics driver the page is drawn by the processor: any blur then steals time from the model.
  function softwareDrawn() {
    try { const g = document.createElement('canvas').getContext('webgl'); if (!g) return true;
      const x = g.getExtension('WEBGL_debug_renderer_info'); const n = x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : ''; const l = g.getExtension('WEBGL_lose_context'); if (l) l.loseContext();
      return /swiftshader|llvmpipe|softpipe|basic render|software/i.test(n); } catch { return false; }
  }
  function auto(specs) {
    const s = specs || {}, g = (s.gpus || [])[0], cpu = s.cpu || {};
    if (!g || (s.ramGB && s.ramGB < 5) || (cpu.threads || s.cores || 8) <= 3) return 'off';
    if (g.vendor === 'nvidia' || g.vendor === 'apple') return 'full';
    if (g.vendor === 'intel') return /\barc\b/i.test(g.name) ? 'full' : 'soft';
    return g.vendor === 'amd' && (g.vramGB || 0) >= 4 ? 'full' : 'soft';
  }
  let last = [null, null];
  function apply(settings, specs) {
    last = [settings || last[0], specs || last[1]]; const st = last[0] || {}, sp = last[1];
    const pick = st.glass || 'auto'; let l = pick;
    if (pick === 'auto') {
      if (!sp) return; // keep what the last start chose until the machine is known
      const key = ((sp.gpus || [])[0] || {}).name || '-';
      let sw = localStorage.getItem('fabro.glassSw'); if (!sw || sw.slice(1) !== key) { sw = (softwareDrawn() ? '1' : '0') + key; localStorage.setItem('fabro.glassSw', sw); }
      l = sw[0] === '1' ? 'off' : auto(sp);
      const cap = localStorage.getItem('fabro.glassCap'); if (cap && STEP.indexOf(cap) < STEP.indexOf(l)) l = cap;
    }
    if (l === 'full' && !canLens) l = 'soft';
    if (matchMedia('(prefers-reduced-transparency: reduce)').matches || localStorage.getItem('fabro.skin') === 'cli') l = 'off';
    set(l);
  }
  function set(l) { localStorage.setItem('fabro.glass', l); if (root.dataset.glass === l) return scan(); root.dataset.glass = l; if (l === 'full') scan(); else clear(); }

  // While the user scrolls, time the frames. Three slow scrolls in a row and "automatic" goes one level down for good.
  let probing = false, slow = 0;
  addEventListener('scroll', () => {
    if (probing || level() === 'off' || ((last[0] || {}).glass || 'auto') !== 'auto') return;
    probing = true; const d = []; let p = 0;
    requestAnimationFrame(function f(t) { if (p) d.push(t - p); p = t; if (d.length < 24) return requestAnimationFrame(f);
      d.sort((a, b) => a - b); slow = d[12] > 28 ? slow + 1 : 0; if (slow >= 3) { slow = 0; const l = STEP[Math.max(0, STEP.indexOf(level()) - 1)]; localStorage.setItem('fabro.glassCap', l); set(l); }
      setTimeout(() => { probing = false; }, 4000); });
  }, { capture: true, passive: true });

  // ── lens ──
  // A rounded slab of glass bends light only near its edge. The displacement map holds, per pixel, how far to look
  // inwards (red = x, green = y, 128 = nowhere). One map per size, shared by every element of that size.
  let defs = null; const made = new Map(); const seen = new WeakSet();
  const ro = new ResizeObserver((es) => { if (level() !== 'full') return; for (const e of es) schedule(e.target); });
  const queue = new Set(); let qT = 0;
  function schedule(el) { queue.add(el); clearTimeout(qT); qT = setTimeout(() => { const l = [...queue]; queue.clear(); l.forEach(fit); }, 40); }
  function mapUrl(w, h, r, bezel) {
    const k = 0.5; const W = Math.max(4, Math.round(w * k)), H = Math.max(4, Math.round(h * k)); const R = Math.min(r * k, W / 2, H / 2), B = Math.max(2, Math.min(bezel * k, Math.min(W, H) / 2));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); const im = g.createImageData(W, H); const d = im.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const px = x + 0.5 - W / 2, py = y + 0.5 - H / 2; const qx = Math.abs(px) - (W / 2 - R), qy = Math.abs(py) - (H / 2 - R);
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0); const len = Math.hypot(ox, oy);
      const depth = R - len - Math.min(Math.max(qx, qy), 0); // distance to the edge, inside
      let nx = 0, ny = 0;
      if (len > 0.001) { nx = ox / len; ny = oy / len; } else if (qx > qy) nx = 1; else ny = 1;
      const t = Math.min(1, Math.max(0, 1 - depth / B)); const m = 1 - Math.sqrt(1 - t * t); // circular bezel
      const i = (y * W + x) * 4;
      d[i] = 128 - Math.sign(px) * nx * m * 127; d[i + 1] = 128 - Math.sign(py) * ny * m * 127; d[i + 2] = 128; d[i + 3] = 255;
    }
    g.putImageData(im, 0, 0); return cv.toDataURL();
  }
  const node = (n, a, kids = []) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); kids.forEach((c) => e.appendChild(c)); return e; };
  function lensFor(w, h, r) {
    const id = `lg-${w}-${h}-${r}`; if (made.has(id)) { const f = made.get(id); made.delete(id); made.set(id, f); return id; }
    if (!defs) { const svg = node('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' }); defs = node('defs', {}); svg.appendChild(defs); document.body.appendChild(svg); }
    const small = h < 48; const bezel = small ? 12 : 22, scale = small ? 26 : 58, blur = small ? 5 : 9;
    const f = node('filter', { id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' }, [
      node('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: blur, result: 'b' }),
      node('feImage', { href: mapUrl(w, h, r, bezel), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'm' }),
      node('feDisplacementMap', { in: 'b', in2: 'm', scale, xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' }),
      node('feColorMatrix', { in: 'd', type: 'saturate', values: 1.6 }),
    ]);
    defs.appendChild(f); made.set(id, f);
    if (made.size > 24) { const [old, el] = made.entries().next().value; made.delete(old); el.remove(); }
    return id;
  }
  function fit(el) {
    if (!el.isConnected || level() !== 'full') return;
    const w = Math.round(el.offsetWidth / 2) * 2, h = Math.round(el.offsetHeight / 2) * 2; if (w < 20 || h < 20 || w * h > 700000) return;
    const r = Math.min(Math.round(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0), Math.floor(h / 2));
    const url = `url(#${lensFor(w, h, r)})`;
    if (el.style.getPropertyValue('--lens') !== url) { el.style.setProperty('--lens', url); el.classList.add('lens'); }
  }
  function scan() {
    if (level() !== 'full') return;
    for (const el of document.querySelectorAll(LENS)) if (!seen.has(el)) { seen.add(el); ro.observe(el); } // the observer's first call fits it
  }
  function clear() { for (const el of document.querySelectorAll('.lens')) { el.classList.remove('lens'); el.style.removeProperty('--lens'); } for (const f of made.values()) f.remove(); made.clear(); }

  // ───────────────────────────── motion ─────────────────────────────
  const ease = (n) => getComputedStyle(root).getPropertyValue(n).trim() || 'ease-out';
  function flip(el, from) {
    if (!el || !from || !el.isConnected || calm()) return;
    const to = el.getBoundingClientRect(); const dx = from.left - to.left, dy = from.top - to.top;
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
    el.animate([{ transform: `translate(${dx}px,${dy}px) scaleX(${(from.width / to.width).toFixed(4)})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], { duration: 560, easing: ease('--spring') });
  }
  const pills = new Map(); // which control → x and width of its last selected segment
  function pill(box = document) {
    for (const seg of box.querySelectorAll('.segs, .pk-tabs')) {
      const on = seg.querySelector('button.on'); if (!on) continue;
      const g = seg.closest('.group'), key = seg.className + '|' + (g ? (g.querySelector('h5') || {}).textContent : ''), now = { x: on.offsetLeft, w: on.offsetWidth }, old = pills.get(key); pills.set(key, now);
      if (!old || old.x === now.x || !now.w || calm()) continue;
      on.animate([{ transform: `translateX(${old.x - now.x}px) scaleX(${(old.w / now.w).toFixed(3)})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], { duration: 460, easing: ease('--spring'), pseudoElement: '::before' });
    }
  }
  return { apply, level, scan, flip, pill, calm, canLens, auto, uncap: () => localStorage.removeItem('fabro.glassCap') };
})();
