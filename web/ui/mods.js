// Fabro — applique les mods activés et le thème importé choisi (Réglages › Extensions).
// A mod's CSS is injected as a <style>; its JS runs once in the page (the user imported and enabled it).
/* global fabro */
(() => {
  const ran = new Set();
  async function apply() {
    let a; try { a = await fabro.invoke('mods:active'); } catch { return; }
    document.querySelectorAll('style[data-mod]').forEach((s) => s.remove());
    const add = (id, css) => { const s = document.createElement('style'); s.dataset.mod = id; s.textContent = css; document.head.appendChild(s); };
    for (const m of a.mods) {
      if (m.css) add(m.id, m.css);
      if (m.js && !ran.has(m.id)) { ran.add(m.id); try { new Function('fabro', m.js)(window.fabro); } catch (e) { console.warn('mod', m.id, e); } }
    }
    const skin = localStorage.getItem('fabro.skin') || '';
    if (skin.startsWith('mod:')) { const t = a.themes.find((x) => 'mod:' + x.id === skin); if (t && t.css) add('theme', t.css); }
  }
  window.FabroMods = { apply };
})();
