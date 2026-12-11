// Fabro — API des mods (fabro.mod). Un mod activé reçoit `fabro` et peut :
//   fabro.mod.panel({ id, title, icon, render(el) })      une entrée dans la barre latérale et sa page
//   fabro.mod.command('nom', { description, run(args, api) })   « /nom … » dans la barre de chat
//   fabro.mod.on('reply' | 'send', fn)                    après chaque réponse / avant chaque envoi (fn(texte))
//   fabro.mod.notice(texte)                                un message discret
// api (pour une commande) : api.send(texte) envoie à l'IA, api.insert(texte) écrit dans la barre de chat.
// Voir MODDING.md.
/* global fabro */
(() => {
  const panels = new Map(); const commands = new Map(); const hooks = { reply: [], send: [] };
  const ui = () => window.FabroUI;
  const mod = {
    panel(p) { if (!p || !p.id || typeof p.render !== 'function') throw new Error('panel : id et render requis'); panels.set(String(p.id), { title: String(p.title || p.id), icon: p.icon || 'puzzle', render: p.render }); ui() && ui().refreshSide && ui().refreshSide(); },
    command(name, c) { const n = String(name).replace(/^\//, '').toLowerCase(); if (!/^[a-z0-9-]{1,30}$/.test(n)) throw new Error('commande : nom invalide'); commands.set(n, { description: String((c && c.description) || ''), run: c && c.run }); },
    on(ev, fn) { if (hooks[ev] && typeof fn === 'function') hooks[ev].push(fn); },
    notice(t) { ui() && ui().notice(String(t)); },
  };
  if (window.fabro) window.fabro.mod = mod;

  window.FabroModAPI = {
    panels: () => [...panels.entries()].map(([id, p]) => ({ id, ...p })),
    renderPanel(id, el) { const p = panels.get(id); if (!p) return false; el.innerHTML = '<div class="content mod-panel"><div class="col" style="padding-top:28px"></div></div>'; try { p.render(el.querySelector('.col')); } catch (e) { el.querySelector('.col').textContent = 'Erreur du mod : ' + e.message; } return true; },
    commands: () => [...commands.entries()].map(([n, c]) => ({ name: n, description: c.description })),
    // « /nom args » : true when a command took the text.
    async tryCommand(text, api) {
      const m = /^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/i.exec(String(text).trim()); if (!m) return false;
      const c = commands.get(m[1].toLowerCase()); if (!c || typeof c.run !== 'function') return false;
      try { await c.run(m[2] || '', api); } catch (e) { mod.notice('/' + m[1] + ' : ' + e.message); }
      return true;
    },
    emit(ev, text) { let t = text; for (const f of hooks[ev] || []) { try { const r = f(t); if (ev === 'send' && typeof r === 'string') t = r; } catch (e) { console.warn('mod hook', e); } } return t; },
  };
})();
