// Fabro — menu of a conversation: from "…", or a right click in the sidebar, the home page and the lists.
/* global fabro */
window.FabroConvMenu = (() => {
  const hidden = new Set(); // deleted a few seconds ago, still recoverable with "Annuler"
  const markdown = (c) => `# ${c.title || 'Conversation'}\n\n` + c.messages.filter((m) => m.content).map((m) => `**${m.role === 'user' ? 'Moi' : 'Fabro'}**\n\n${m.content}`).join('\n\n---\n\n') + '\n';

  function rename(C, id) {
    const row = C.$(`.side .conv[data-conv="${id}"]`), c = C.S.convs.find((x) => x.id === id) || {};
    if (!row) return; // hidden sidebar: nothing to edit in place
    const t = C.$('.t', row), inp = document.createElement('input'); inp.className = 'ren'; inp.value = c.title || ''; inp.maxLength = 120; t.replaceWith(inp); inp.focus(); inp.select();
    let over = false;
    const end = async (keep) => {
      if (over) return; over = true; const v = inp.value.trim(); C.$('.side-in').__h = null;
      if (keep && v && v !== c.title) { c.title = v; if (C.S.conv && C.S.conv.id === id) C.S.conv.title = v; await fabro.invoke('conv:rename', id, v).catch((e) => C.notice(e.message)); C.render(); await C.refreshConvs(); } else C.paintSide();
    };
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); }; inp.onkeyup = (e) => e.preventDefault(); inp.onblur = () => end(true);
    inp.onclick = (e) => e.stopPropagation();
  }
  function del(C, id) {
    hidden.add(id); if (C.S.conv && C.S.conv.id === id) C.newChat(); else C.render();
    const t = setTimeout(async () => { await fabro.invoke('conv:delete', id).catch((e) => C.notice(e.message)); hidden.delete(id); C.refreshConvs(); }, 6200);
    C.notice('Conversation supprimée.', { label: 'Annuler', run: () => { clearTimeout(t); hidden.delete(id); C.render(); } });
  }
  async function move(C, at, id) {
    await C.refreshProjects(); const cur = (C.S.convs.find((x) => x.id === id) || {}).project || null;
    const q = C.pop(at, `${C.S.projects.map((x) => `<button class="mi" data-p="${x.id}">${C.icon(x.id === cur ? 'check' : 'folder')}${C.esc(x.name)}</button>`).join('')}${cur ? `<button class="mi" data-p="">${C.icon('x')}Sortir du projet</button>` : ''}<button class="mi" data-p="new">${C.icon('plus')}Nouveau projet…</button>`, 'down'); q.classList.add('ctx');
    q.onclick = async (ev) => {
      const o = ev.target.closest('[data-p]'); if (!o) return; q.remove(); let pid = o.dataset.p;
      if (pid === 'new') { const n = prompt('Nom du projet'); if (!n || !n.trim()) return; pid = (await fabro.invoke('projects:create', n.trim())).id; }
      await fabro.invoke('conv:move', id, pid || null); if (C.S.conv && C.S.conv.id === id) { C.S.conv.project = pid || null; C.S.project = pid || null; }
      await C.refreshProjects(); C.refreshConvs(); C.notice(pid ? 'Rangé dans le projet.' : 'Sorti du projet.');
    };
  }
  function open(at, id, C) {
    const c = C.S.convs.find((x) => x.id === id) || C.S.conv || {}, side = C.S.sb === 'full';
    const it = (k, i, l, cls = '') => `<button class="mi ${cls}" data-c="${k}">${C.icon(i)}${l}</button>`;
    const p = C.pop(at, it('pin', 'pin', c.pinned ? 'Désépingler' : 'Épingler') + (side ? it('rename', 'edit', 'Renommer') : '') + it('move', 'folder', 'Ranger dans un projet') + '<hr>'
      + it('copy', 'copy', 'Copier la conversation') + it('share', 'share', 'Partager le lien') + it('export', 'download', 'Exporter (HTML et JSON)') + '<hr>' + it('delete', 'trash', 'Supprimer', 'bad'), 'down');
    p.classList.add('ctx');
    p.onclick = async (e) => {
      const b = e.target.closest('[data-c]'); if (!b) return; p.remove();
      try {
        switch (b.dataset.c) {
          case 'pin': c.pinned = !c.pinned; await fabro.invoke('conv:pin', id, c.pinned); return C.refreshConvs();
          case 'rename': return rename(C, id);
          case 'move': return move(C, at, id);
          case 'copy': await navigator.clipboard.writeText(markdown(await fabro.invoke('conv:get', id))); return C.notice('Conversation copiée.');
          case 'share': return window.FabroCloud.share('conv', id, c.title);
          case 'export': { const r = await fabro.invoke('conv:export', id, true); return C.notice(`Exporté (anonymisé) dans ${r.dir}`); }
          case 'delete': return del(C, id);
        }
      } catch (err) { C.notice(err.message || String(err)); }
    };
  }
  return { open, hidden, markdown };
})();
