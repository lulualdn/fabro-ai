// Projects view: the list, then one project (instructions, the summary Fabro keeps, its chats, « Nouveau chat ici »).
(() => {
  let openId = null;
  function view(el, C) {
    const { S, esc, icon } = C;
    if (openId) return page(el, C);
    el.innerHTML = `<div class="content"><div class="col" style="padding-top:28px">
      <div class="row-h"><h3 style="margin:0;font-size:20px">Projets</h3><span class="sp"></span><button class="btn pri" data-pj="new">${icon('plus')}Nouveau projet</button></div>
      <p class="lead" style="margin:6px 0 16px">Un projet regroupe des chats. Ses consignes et son résumé suivent chaque chat du projet.</p>
      <div class="list">${S.projects.length ? S.projects.map((p) => `<button class="li pj-row" data-pj-open="${p.id}">${icon('folder')}<span>${esc(p.name)}</span><span class="sp"></span><span class="meta">${p.chats} chat${p.chats > 1 ? 's' : ''}</span></button>`).join('') : '<p class="meta" style="padding:12px 0">Pas encore de projet.</p>'}</div></div></div>`;
  }
  async function page(el, C) {
    const { esc, icon } = C;
    const p = await fabro.invoke('projects:get', openId).catch(() => null);
    if (!p) { openId = null; return view(el, C); }
    const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`; };
    el.innerHTML = `<div class="content"><div class="col" style="padding-top:20px">
      <button class="lnk" data-pj="back">${icon('left') || '‹'} Projets</button>
      <div class="row-h" style="margin:8px 0 14px">${icon('folder')}<input class="pj-name" id="pj-name" value="${esc(p.name)}"><span class="sp"></span><button class="btn pri" data-pj="chat">${icon('plus')}Nouveau chat ici</button><button class="ib" data-pj="menu" title="Plus">${icon('dots')}</button></div>
      <div class="group"><h5>Consignes du projet</h5><textarea id="pj-instr" rows="3" placeholder="Ex. : public visé, ton, contraintes… Fabro les suit dans tous les chats du projet.">${esc(p.instructions || '')}</textarea></div>
      <div class="group"><h5>Résumé ${p.summary ? `<small class="meta">mis à jour ${ago(p.summary.at)}</small>` : ''}</h5>
        <div class="pj-sum">${p.summary ? esc(p.summary.text).replace(/\n/g, '<br>') : '<span class="meta">Fabro écrit le résumé après le premier chat du projet.</span>'}</div>
        <button class="btn" data-pj="sum" ${p.chats.length ? '' : 'disabled'}>${icon('refresh') || ''}Mettre à jour le résumé</button></div>
      <div class="group"><h5>Chats</h5><div class="list">${p.chats.length ? p.chats.map((c) => `<button class="li" data-conv="${c.id}"><span>${esc(c.title || 'Sans titre')}</span><span class="sp"></span><span class="meta">${ago(c.updatedAt)}</span></button>`).join('') : '<p class="meta">Pas encore de chat. Ouvre-en un ici, ou range un chat existant avec son menu « … ».</p>'}</div></div>
    </div></div>`;
    const save = () => fabro.invoke('projects:save', { id: p.id, name: el.querySelector('#pj-name').value.trim() || p.name, instructions: el.querySelector('#pj-instr').value }).then(() => C.refreshProjects()).catch(() => {});
    el.querySelector('#pj-name').onchange = save; el.querySelector('#pj-instr').onchange = save;
  }
  async function click(t, C) {
    const a = t.dataset.pj, id = t.dataset.pjOpen;
    if (id) { openId = id; return C.renderView(); }
    if (a === 'back') { openId = null; return C.renderView(); }
    if (a === 'new') {
      const d = C.dialog(`<h3>Nouveau projet</h3><input class="search-in" id="pj-new" placeholder="Nom du projet" autofocus><div class="row-b end"><button class="btn" data-no>Annuler</button><button class="btn pri" data-yes>Créer</button></div>`);
      const go = async () => { const n = d.querySelector('#pj-new').value.trim(); if (!n) return; d.remove(); const p = await fabro.invoke('projects:create', n); await C.refreshProjects(); openId = p.id; C.renderView(); };
      d.querySelector('#pj-new').onkeydown = (e) => { if (e.key === 'Enter') go(); };
      d.addEventListener('click', (e) => { if (e.target.closest('[data-yes]')) go(); else if (e.target.closest('[data-no]')) d.remove(); });
      setTimeout(() => d.querySelector('#pj-new').focus(), 0); return;
    }
    if (a === 'chat') { C.S.project = openId; return C.newChat(true); }
    if (a === 'sum') { t.disabled = true; t.textContent = 'Résumé en cours…'; try { await fabro.invoke('projects:summarize', openId); } catch (e) { C.notice(e.message); } return C.renderView(); }
    if (a === 'menu') {
      const p = C.pop(t, `<button class="mi" data-c="del">${C.icon('trash')}Supprimer le projet</button>`, 'down');
      p.onclick = async (e) => { if (!e.target.closest('[data-c]')) return; p.remove(); if (!confirm('Supprimer ce projet ? Ses chats sont gardés, hors projet.')) return; await fabro.invoke('projects:delete', openId); openId = null; await C.refreshProjects(); C.renderView(); };
    }
  }
  window.FabroProjects = { view, click, open: (id) => { openId = id; }, current: () => openId };
})();
