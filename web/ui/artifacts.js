// Fabro — Artefacts : liste, ouverture dans un cadre isolé, et pont `fabro.ai` pour que l'artefact utilise l'IA locale.
// The iframe is sandboxed without allow-same-origin: it can only talk to us with postMessage.
/* global fabro */
(() => {
  let C, openId = null, frame = null;
  const allowed = new Set(JSON.parse(localStorage.getItem('fabro.artAI') || '[]'));
  const BRIDGE = `<script>(function(){var n=0,w={};addEventListener('message',function(e){var d=e.data||{};if(!d.__fabro||!w[d.id])return;var p=w[d.id];if(d.tok&&p.cb)p.cb(d.tok);if(d.done){delete w[d.id];d.error?p.no(new Error(d.error)):p.ok(d.text);}});
function call(kind,m,cb){return new Promise(function(ok,no){var id=++n;w[id]={ok:ok,no:no,cb:cb};parent.postMessage({__fabro:1,id:id,kind:kind,messages:typeof m==='string'?[{role:'user',content:m}]:m},'*');});}
window.fabro={ai:{chat:function(m){return call('chat',m);},stream:function(m,cb){return call('stream',m,cb);}}};
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href]');if(!a||!/^https?:/i.test(a.href))return;e.preventDefault();parent.postMessage({__fabro:1,kind:'link',url:a.href,title:(a.textContent||'').trim().slice(0,80),ext:e.ctrlKey||e.metaKey},'*');},true);})();<\/script>`;
  const withBridge = (html) => (/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + BRIDGE) : BRIDGE + html);

  async function view(el, ctx) {
    C = ctx;
    if (openId) return viewer(el, openId);
    const l = await fabro.invoke('art:list').catch(() => []);
    el.innerHTML = `<div class="content"><div class="col" style="padding-top:28px"><div class="art-h"><h3>Artefacts</h3><span class="sp"></span>
      <button class="btn" data-art-import>${C.icon('upload')}Importer une page HTML</button></div>
      <p class="lead">Les pages, apps et documents créés par Fabro. Ils peuvent utiliser l'IA locale avec <code>fabro.ai</code>.</p>
      <div class="art-grid">${l.map((a) => `<button class="art-card rise" data-art="${a.id}"><div class="th"><iframe sandbox tabindex="-1" srcdoc="${C.esc(a.preview)}"></iframe></div><b>${C.esc(a.title || 'Sans titre')}</b><small>${new Date(a.updated).toLocaleDateString('fr-FR')} · ${a.versions} version${a.versions > 1 ? 's' : ''}</small></button>`).join('')
        || '<p class="empty">Pas encore d\'artefact. Demande une page ou une petite app en mode Agent, ou importe une page HTML.</p>'}</div></div></div>`;
  }
  async function viewer(el, id) {
    const a = await fabro.invoke('art:get', id);
    if (!a) { openId = null; return view(el, C); }
    const v = a.versions[a.versions.length - 1];
    el.innerHTML = `<div class="art-view"><div class="art-bar"><button class="back" data-art-back>${C.icon('back')}Artefacts</button><b>${C.esc(a.title)}</b><span class="sp"></span>
      <span class="meta" id="art-ai">${allowed.has(id) ? 'IA autorisée' : ''}</span><button class="btn" data-cloud-pub="artifact" data-id="${id}" data-name="${C.esc(a.title)}">${C.icon('share')}Publier</button><button class="ib" data-art-del="${id}" title="Supprimer">${C.icon('trash')}</button></div>
      <iframe id="art-frame" sandbox="allow-scripts allow-forms allow-modals allow-popups"></iframe></div>`;
    frame = el.querySelector('#art-frame');
    frame.srcdoc = withBridge(v.content || '');
  }

  async function permit(id) {
    const s = C.S.settings.artifactsAI || {};
    if (s.on === false) throw new Error('L\'IA est désactivée pour les artefacts (Réglages › IA dans les artefacts).');
    if (s.ask === false || allowed.has(id)) return;
    const ok = await new Promise((res) => {
      const d = C.dialog(`<h3>Cet artefact veut utiliser l'IA</h3><p>Il pourra envoyer des demandes à ton modèle local. Rien ne part en ligne.</p>
        <div class="row-b end"><button class="btn" data-no>Refuser</button><button class="btn pri" data-yes>Autoriser</button></div>`);
      d.addEventListener('click', (e) => { if (e.target.closest('[data-yes]')) { d.remove(); res(true); } else if (e.target.closest('[data-no],[data-r]') || e.target === d) { d.remove(); res(false); } });
    });
    if (!ok) throw new Error('Refusé par l\'utilisateur.');
    allowed.add(id); localStorage.setItem('fabro.artAI', JSON.stringify([...allowed]));
    const m = document.getElementById('art-ai'); if (m) m.textContent = 'IA autorisée';
  }
  let unsub = null;
  window.addEventListener('message', async (e) => {
    const d = e.data || {};
    if (!d.__fabro || !frame || e.source !== frame.contentWindow) return;
    if (d.kind === 'link') {
      // links of an artifact: the built-in browser (Ctrl+click or the « Liens » setting: the computer's browser)
      if (!/^https?:\/\//i.test(String(d.url || ''))) return;
      const ext = d.ext || (C.S.settings.links === 'external');
      if (!ext && C.S.settings.links !== 'window' && window.FabroPeek) return window.FabroPeek.web(String(d.url));
      return fabro.tauri.core.invoke(ext ? 'open_external' : 'browse_open', { url: String(d.url), title: String(d.title || '') || undefined }).catch((err) => C.notice('Lien : ' + err));
    }
    const reply = (o) => frame && frame.contentWindow && frame.contentWindow.postMessage({ __fabro: 1, id: d.id, ...o }, '*');
    try {
      await permit(openId);
      if (d.kind === 'stream') {
        const key = openId + ':' + d.id;
        unsub = unsub || fabro.on('ai', (x) => { const [, i] = String(x.id).split(':'); if (x.id.startsWith(openId + ':')) frame.contentWindow.postMessage({ __fabro: 1, id: +i, tok: x.tok }, '*'); });
        const r = await fabro.invoke('ai:stream', { id: key, artifact: openId, messages: d.messages });
        reply({ done: true, text: r.text });
      } else {
        const r = await fabro.invoke('ai:chat', { artifact: openId, messages: d.messages });
        reply({ done: true, text: r.text });
      }
    } catch (err) { reply({ done: true, error: String(err.message || err) }); }
  });

  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-art],[data-art-back],[data-art-del],[data-art-import]'); if (!t || !C) return;
    if (t.dataset.art) { openId = t.dataset.art; return C.renderView(); }
    if (t.hasAttribute('data-art-back')) { openId = null; frame = null; return C.renderView(); }
    if (t.dataset.artDel) { if (!confirm('Supprimer cet artefact ?')) return; await fabro.invoke('art:delete', t.dataset.artDel); openId = null; frame = null; return C.renderView(); }
    if (t.hasAttribute('data-art-import')) {
      const f = await window.FabroPick('.html,.htm'); if (!f) return;
      const a = await fabro.invoke('art:import', { name: f.name, text: f.text });
      openId = a.id; C.renderView();
    }
  });

  // Small helper shared with the settings: pick a local file and read it as text.
  window.FabroPick = (accept) => new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.style.display = 'none';
    i.onchange = async () => { const f = i.files[0]; i.remove(); if (!f) return res(null); res({ name: f.name, text: await f.text() }); };
    document.body.appendChild(i); i.click();
  });
  // Opened from a chat: over the conversation, same sandbox and same fabro.ai bridge.
  async function overlay(id, ctx) {
    C = ctx || C;
    const a = await fabro.invoke('art:get', id); if (!a) return C.notice('Artefact introuvable.');
    const v = a.versions[a.versions.length - 1];
    document.querySelectorAll('.art-over').forEach((x) => x.remove());
    const o = document.createElement('div'); o.className = 'art-over';
    o.innerHTML = `<div class="art-bar"><b>${C.esc(a.title)}</b><span class="sp"></span><button class="btn" data-cloud-pub="artifact" data-id="${id}" data-name="${C.esc(a.title)}">${C.icon('share')}Publier</button>
      <button class="ib" data-over-close title="Fermer (Échap)">${C.icon('close') || '×'}</button></div><iframe sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"></iframe>`;
    if (window.FabroPeek && !(ctx && ctx.full)) window.FabroPeek.art(o); else (document.querySelector('.win') || document.body).appendChild(o);
    openId = id; frame = o.querySelector('iframe'); frame.srcdoc = withBridge(v.content || '');
    const close = () => { o.remove(); if (o.classList.contains('in-peek') && window.FabroPeek) window.FabroPeek.close(); openId = null; frame = null; removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    o.querySelector('[data-over-close]').onclick = close; addEventListener('keydown', esc);
  }
  window.FabroArtifacts = { view, overlay, close: () => { openId = null; frame = null; } };
})();
