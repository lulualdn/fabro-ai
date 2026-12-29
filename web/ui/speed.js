// Fabro — « Vitesse », dans Réglages › Modèles › un modèle : ce qui est mesuré sur ce PC, l'accélérateur du modèle, et un bouton pour mesurer.
/* global fabro */
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n1 = (x) => (+x).toFixed(1).replace('.', ','), mo = (b) => (b < 1e9 ? Math.round(b / 1e6) + ' Mo' : n1(b / 1e9) + ' Go');
  const NAMES = { mtp: 'MTP', dflash: 'DFlash', dspark: 'DSpark', eagle3: 'EAGLE-3' }, KIND = { prose: 'texte', code: 'code', json: 'données' };
  const WHERE = { gpu: 'Tout sur la carte graphique', moe: 'Partagé : carte graphique et RAM', split: 'Partagé : carte graphique et RAM', cpu: 'Sur le processeur' };
  const SHARE = { ffn: 'calculs lourds en RAM', cache: 'experts les plus utilisés gardés sur la carte', 'cache-cpu': 'experts partagés entre carte et processeur' };
  const name = (l) => (l === 'llama.cpp' ? 'Normal' : /ngram/.test(l) ? 'Répétitions du texte' : l);
  const why = (o) => (/tool/.test(o) ? 'Les outils ne marchent plus avec.' : /answers/.test(o) ? 'Ses réponses changent.' : 'Ne démarre pas avec ce moteur.');
  const live = new Map(); // model id → { box, data, step }

  function html(d, step) {
    const r = d.result, rows = [];
    if (d.layout) rows.push(`<div class="li"><span>${WHERE[d.layout.mode] || ''}<small class="help">${d.layout.mode === 'cpu' ? '' : `Couches sur la carte : ${esc(d.layout.layers)}. `}${d.layout.threads} threads, contexte ${d.layout.ctx.toLocaleString('fr-FR')}.</small></span></div>`);
    if (d.settings && d.settings.sharing) rows.push(`<div class="li"><span>Répartition choisie<small class="help">${esc(SHARE[d.settings.sharing] || d.settings.sharing)}, mesurée plus rapide ici.</small></span></div>`);
    if (d.offer) rows.push(`<div class="li"><span>Accélérateur ${esc(NAMES[d.offer.kind] || d.offer.kind)}<small class="help">Un petit fichier fait pour ce modèle. Il propose des mots d'avance et le modèle vérifie chacun d'eux : même qualité, plus vite.</small></span><span class="sp"></span><button class="btn" data-sp="add" ${step ? 'disabled' : ''}>Ajouter (${mo(d.offer.bytes)})</button></div>`);
    for (const a of d.accel) rows.push(`<div class="li"><span>Accélérateur ${esc(NAMES[a.kind] || a.kind)}<small class="help">Installé, ${mo(a.bytes)}. Utilisé seulement s'il gagne la mesure.</small></span></div>`);
    if (r && r.base) {
      const gain = r.best && r.best > r.base ? Math.round((r.best / r.base - 1) * 100) : 0, max = Math.max(...r.rows.map((x) => x.tokPerSec || 0), 1);
      rows.push(`<div class="li col"><span>${gain ? `${gain} % plus rapide qu'au départ` : 'Le réglage normal est le plus rapide ici'}<small class="help">Mesuré sur ce PC le ${new Date(r.at).toLocaleDateString('fr-FR')}, en jetons par seconde. Un jeton, c'est un mot ou un bout de mot.</small></span>
        <div class="sp-rows">${r.rows.map((x) => `<div class="sp-row ${x.id === r.winner ? 'on' : ''}"><span>${esc(name(x.label))}</span><i><b style="width:${Math.round((x.tokPerSec || 0) / max * 100)}%"></b></i><em>${x.out ? 'écarté' : n1(x.tokPerSec)}</em><small>${x.out ? why(x.out) : x.by.map(([k, v]) => `${KIND[k] || k} ${n1(v)}`).join(' · ')}</small></div>`).join('')}</div></div>`);
    }
    const say = step ? step.text : r ? '' : 'Quelques minutes. Fabro le fait aussi tout seul quand le PC est au repos.';
    rows.push(`<div class="li"><span>${step ? 'Mesure en cours' : 'Trouver le plus rapide'}<small class="help">${esc(say)}</small></span><span class="sp"></span>${step ? '<button class="btn" data-sp="cancel">Arrêter</button>' : `<button class="btn" data-sp="measure">${r ? 'Mesurer à nouveau' : 'Mesurer'}</button>`}</div>`);
    return `<div class="list">${rows.join('')}</div>`;
  }
  const draw = (id) => { const x = live.get(id); if (x && x.box.isConnected && x.data) x.box.innerHTML = html(x.data, x.step); };
  async function load(id) { const x = live.get(id); if (!x) return; try { x.data = await fabro.invoke('speed:get', id); if (!x.data.running) x.step = null; draw(id); } catch (e) { x.box.innerHTML = `<p class="meta">${esc(e.message)}</p>`; } }
  function fill(box) {
    box.dataset.done = 1; const id = box.dataset.speed; live.set(id, { box, data: null, step: (live.get(id) || {}).step || null }); box.innerHTML = '<div class="list"><div class="li"><span class="meta">Lecture…</span></div></div>'; load(id);
    box.onclick = async (e) => {
      const b = e.target.closest('[data-sp]'); if (!b) return; const x = live.get(id), a = b.dataset.sp;
      if (a === 'cancel') { fabro.invoke('speed:cancel'); return; }
      x.step = { text: a === 'add' ? 'Téléchargement…' : 'Recherche des meilleurs réglages…' }; draw(id);
      try { x.data = await fabro.invoke('speed:' + a, id); if (a === 'add') { x.step = { text: 'Recherche des meilleurs réglages…' }; draw(id); x.data = await fabro.invoke('speed:measure', id); } } catch (err) { window.FabroUI && window.FabroUI.notice && window.FabroUI.notice(err.message); }
      x.step = null; draw(id);
    };
  }
  fabro.on('speed', (d) => { const x = live.get(d.id); if (!x) return; if (d.step === 'end') return; x.step = { text: d.step === 'download' ? `Téléchargement : ${Math.round((d.part || 0) * 100)} %` : d.step === 'accel' ? (d.label ? `Essai : ${name(d.label)}${d.tokPerSec ? `, ${n1(d.tokPerSec)} jetons/s` : ''}` : 'Essai des accélérateurs…') : 'Recherche des meilleurs réglages…' }; draw(d.id); });
  new MutationObserver(() => { document.querySelectorAll('[data-speed]:not([data-done])').forEach(fill); }).observe(document.documentElement, { childList: true, subtree: true });
  window.FabroSpeed = { html };
})();
