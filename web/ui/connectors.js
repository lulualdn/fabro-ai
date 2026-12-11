// Fabro — Réglages › Connecteurs : agenda, RSS, GitHub, Notion, API web, dossiers contrôlés.
// Utilisés par les modes Agent. Les jetons sont chiffrés et jamais renvoyés à l'interface.
/* global fabro */
(() => {
  const pages = (window.FabroPages = window.FabroPages || {});
  let open = ''; let result = {};

  pages.connectors = async (C, h) => {
    const l = await h.tryInv('connectors:list', []);
    const esc = C.esc;
    const card = (c) => {
      const isOpen = open === c.id;
      const state = c.enabled ? (c.configured ? '<span class="meta state ok">Actif</span>' : '<span class="meta state">À configurer</span>') : '';
      const form = isOpen ? `<div class="cn-form">${c.fields.map((f) => `<label class="li fld"><span>${esc(f.label)}${f.secret && f.set ? '<small class="help">Enregistré. Laisse vide pour garder.</small>' : ''}</span><span class="sp"></span>
          ${f.list ? `<textarea data-cn-f="${f.key}" rows="3" placeholder="${esc(f.ph)}">${esc(f.value)}</textarea>` : `<input data-cn-f="${f.key}" type="${f.secret ? 'password' : 'text'}" value="${esc(f.value)}" placeholder="${esc(f.ph)}" autocomplete="off">`}</label>`).join('')}
        <div class="row-b">${c.fields.length ? `<button class="btn pri" data-cn="save" data-id="${c.id}">Enregistrer</button>` : ''}<button class="btn" data-cn="test" data-id="${c.id}">Tester</button><span class="meta">Outils : ${c.tools.map((t) => esc(c.id + '.' + t)).join(', ')}</span></div>
        ${result[c.id] ? `<pre class="cn-out ${result[c.id].ok ? '' : 'err'}">${esc(result[c.id].text || '(vide)')}</pre>` : ''}</div>` : '';
      return `<div class="cn ${isOpen ? 'open' : ''}"><div class="li"><span class="cn-ic">${h.ic(c.icon, 'plug')}</span><span>${esc(c.name)} ${state}<small class="help">${esc(c.desc)}</small></span><span class="sp"></span>
        <button class="btn" data-cn="open" data-id="${c.id}">${isOpen ? 'Fermer' : c.fields.length ? 'Configurer' : 'Voir'}</button>
        <label class="li sw bare"><input type="checkbox" data-cn-on="${c.id}" ${c.enabled ? 'checked' : ''}><i class="tg"></i></label></div>${form}</div>`;
    };
    return h.head('Connecteurs', 'Des sources que l\'IA peut utiliser en mode Agent : ton agenda, tes flux, tes dépôts, tes notes. Rien n\'est lu sans que tu l\'actives.')
      + h.group('', `<div class="list cns">${l.map(card).join('')}</div>`)
      + h.group('', `<p class="meta">Besoin d'autre chose ? Ajoute un serveur MCP dans Extensions › Serveurs MCP.</p>`);
  };

  const refresh = () => window.FabroSettings && window.FabroSettings.refresh();
  document.addEventListener('click', async (e) => {
    const t = e.target.closest && e.target.closest('[data-cn]'); if (!t || !t.closest('#sbody')) return;
    e.preventDefault(); const id = t.dataset.id; const a = t.dataset.cn;
    if (a === 'open') { open = open === id ? '' : id; return refresh(); }
    if (a === 'save') {
      const patch = {}; t.closest('.cn').querySelectorAll('[data-cn-f]').forEach((f) => { const secret = f.type === 'password'; if (!secret || f.value) patch[f.dataset.cnF] = f.value; });
      patch.enabled = true;
      await fabro.invoke('connectors:save', id, patch).catch((err) => { result[id] = { ok: false, text: err.message }; });
      t.textContent = 'Enregistré';
    }
    if (a === 'test' || a === 'save') { t.disabled = true; result[id] = await fabro.invoke('connectors:test', id).catch((err) => ({ ok: false, text: err.message })); }
    refresh();
  });
  document.addEventListener('change', async (e) => {
    const t = e.target; if (!t.dataset || !t.dataset.cnOn || !t.closest('#sbody')) return;
    await fabro.invoke('connectors:save', t.dataset.cnOn, { enabled: t.checked }).catch(() => {});
    if (t.checked) open = t.dataset.cnOn;
    refresh();
  });
})();
