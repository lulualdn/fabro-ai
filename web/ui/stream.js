// Fabro — writes a growing answer without re-reading it from the start.
// Finished blocks (a blank line outside a code fence, not followed by an indented line) are parsed once and kept;
// only the tail is parsed again. On a PC without a graphics card the model runs on the same processor as this
// window, so updates are spaced out: drawing never takes more than about a tenth of the time.
window.FabroStream = (() => {
  let st = null, timer = 0, next = 0;
  function boundary(text, from) {
    let i = from, fence = '', best = -1; const n = text.length;
    while (i < n) {
      const j = text.indexOf('\n', i); if (j < 0) break; const line = text.slice(i, j), m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (m) { if (!fence) fence = m[1][0]; else if (m[1][0] === fence && /^ {0,3}(`{3,}|~{3,})\s*$/.test(line)) fence = ''; }
      else if (!fence && !line.trim() && i > from) { let k = j + 1; while (k < n && (text[k] === '\n' || text[k] === '\r')) k++; if (text.indexOf('\n', k) > k && !/[ \t]/.test(text[k])) best = k; }
      i = j + 1;
    }
    return best;
  }
  // box: the .md element of the message; render: markdown → safe HTML
  function draw(box, text, render) {
    if (!st || st.box !== box || !text.startsWith(st.head)) { box.innerHTML = '<div class="sd"></div><div class="st"></div>'; st = { box, head: '', at: 0 }; }
    const [doneEl, tail] = box.children, art = text.search(/<artefact\b|\[\[artefact:/i); // an artifact being written stays in the tail, as one card
    const cut = boundary(art < 0 ? text : text.slice(0, art), st.at);
    if (cut > st.at) { doneEl.insertAdjacentHTML('beforeend', render(text.slice(st.at, cut))); st.at = cut; st.head = text.slice(0, cut); }
    tail.innerHTML = render(text.slice(st.at)) + '<span class="caret"></span>';
  }
  // Calls paint now or a little later, depending on what the last one cost.
  function plan(paint) {
    if (timer) return; const wait = Math.max(0, next - performance.now());
    timer = setTimeout(() => requestAnimationFrame(() => { timer = 0; const a = performance.now(); paint(); const cost = performance.now() - a; next = performance.now() + Math.min(500, Math.max(document.hidden ? 1000 : 30, cost * 9)); }), wait);
  }
  function stop() { clearTimeout(timer); timer = 0; next = 0; st = null; }
  return { draw, plan, stop, boundary };
})();
