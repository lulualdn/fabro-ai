// Fabro — compte Fabro en ligne (connexion, publications) et partage par lien.
// Le cœur garde le jeton (web/core/cloud.js) ; ici seulement l'affichage et les dialogues.
/* global fabro */
(() => {
  let me = { user: null };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const UI = () => window.FabroUI;
  const dialog = (html) => UI().dialog(html);
  const notice = (t) => UI().notice(t);
  const refresh = async () => { try { me = await fabro.invoke('cloud:me'); } catch {} return me; };

  // Block shown in the account menu and in Réglages › Mon compte.
  function box(full) {
    const u = me.user;
    if (!u) return `<div class="cloud"><div class="ct"><img class="fl" src="ui/logo.png" alt=""><span><b>Compte Fabro</b><small>Pas connecté</small></span></div>
      <p>Il faut un compte Fabro pour publier tes artefacts, tes mods et tes thèmes. Tes chats restent sur ton ordinateur.</p>
      <div class="ca"><button class="btn pri" data-cloud="signin">Se connecter</button><button class="btn" data-cloud="signup">Créer un compte</button></div></div>`;
    return `<div class="cloud on"><div class="ct"><img class="fl" src="ui/logo.png" alt=""><span><b>${esc(u.name)}</b><small>${esc(u.email)} · lié à ce compte local</small></span></div>
      ${full ? '<div id="cloud-shares" class="cl-shares"><p class="meta">Chargement des publications…</p></div>' : ''}
      <div class="ca">${full ? '' : '<button class="btn" data-cloud="shares">Mes publications</button>'}<button class="btn" data-cloud="signout">Se déconnecter</button>${full ? '<button class="btn danger" data-cloud="delete">Supprimer le compte</button>' : ''}</div></div>`;
  }
  async function fillShares() {
    const el = document.getElementById('cloud-shares'); if (!el) return;
    const l = await fabro.invoke('share:list').catch(() => []);
    const kind = { conv: 'Conversation', artifact: 'Artefact', mods: 'Mod', themes: 'Thème' };
    el.innerHTML = l.length ? `<div class="list">${l.map((s) => `<div class="li"><span>${esc(s.title || 'Sans titre')}<small class="help">${kind[s.kind] || ''} · ${new Date(s.at).toLocaleDateString('fr-FR')}</small></span><span class="sp"></span>
      <button class="btn" data-cloud="copy" data-url="${esc(s.url)}">Copier le lien</button><button class="btn" data-cloud="unshare" data-id="${esc(s.id)}">Retirer</button></div>`).join('')}</div>`
      : '<p class="meta">Rien de publié pour l\'instant.</p>';
  }

  function signDialog(mode) {
    const up = mode === 'signup';
    const d = dialog(`<h3>${up ? 'Créer un compte Fabro' : 'Se connecter à Fabro'}</h3>
      <p class="meta">${up ? 'Gratuit. Sert à publier tes artefacts, mods et thèmes. Tes chats restent sur ton ordinateur.' : 'Avec l\'adresse et le mot de passe de ton compte Fabro.'}</p>
      <form class="cl-form">${up ? '<label>Nom<input name="name" autocomplete="nickname" maxlength="60"></label>' : ''}
        <label>Adresse e-mail<input name="email" type="email" autocomplete="email" required></label>
        <label>Mot de passe<input name="password" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="${up ? 8 : 1}" required></label>
        <p class="cl-err" hidden></p>
        <div class="row-b end"><button type="button" class="btn" data-r="0">Annuler</button><button class="btn pri">${up ? 'Créer le compte' : 'Se connecter'}</button></div></form>
      <p class="meta"><a href="#" data-cloud="${up ? 'signin' : 'signup'}">${up ? 'J\'ai déjà un compte' : 'Pas de compte ? En créer un'}</a></p>`);
    const f = d.querySelector('form'); f.querySelector('input').focus();
    f.onsubmit = async (e) => {
      e.preventDefault(); const b = f.querySelector('.btn.pri'); b.disabled = true; b.textContent = 'Patiente…';
      const o = Object.fromEntries(new FormData(f));
      try { me = await fabro.invoke(up ? 'cloud:signup' : 'cloud:signin', o); d.remove(); notice(up ? 'Compte créé. Tu peux publier.' : 'Connecté.'); repaint(); }
      catch (err) { const p = f.querySelector('.cl-err'); p.hidden = false; p.textContent = /http|request|dns|connect/i.test(err.message) ? 'Pas de connexion au serveur Fabro.' : err.message; b.disabled = false; b.textContent = up ? 'Créer le compte' : 'Se connecter'; }
    };
  }

  // Share a conversation / artifact / mod: makes the link, shows it, copy or remove.
  async function share(kind, id, title) {
    const have = (await fabro.invoke('share:list', kind, id).catch(() => []))[0];
    const conv = kind === 'conv';
    const d = dialog(`<h3>${conv ? 'Partager la conversation' : 'Publier'}${title ? ' · ' + esc(title) : ''}</h3>
      <p class="meta">${conv ? 'Les messages visibles et les sources partent en ligne. Les fichiers joints et les chemins de ton ordinateur restent ici.' : 'La dernière version part en ligne. Toute personne qui a le lien peut la voir.'}</p>
      <div class="cl-link">${have ? `<input readonly value="${esc(have.url)}"><button class="btn" data-cloud="copy" data-url="${esc(have.url)}">Copier</button>` : ''}</div>
      <p class="cl-err" hidden></p>
      <div class="row-b end">${have ? `<button class="btn" data-cloud="unshare" data-id="${esc(have.id)}">Retirer le lien</button><button class="btn" data-r="0">Fermer</button>` : `<button class="btn" data-r="0">Annuler</button><button class="btn pri" data-go>Créer le lien</button>`}</div>`);
    const go = d.querySelector('[data-go]');
    if (go) go.onclick = async () => {
      go.disabled = true; go.textContent = 'Envoi…';
      try {
        const r = await fabro.invoke('share:create', { kind, id });
        d.querySelector('.cl-link').innerHTML = `<input readonly value="${esc(r.url)}"><button class="btn" data-cloud="copy" data-url="${esc(r.url)}">Copier</button>`;
        go.closest('.row-b').innerHTML = '<button class="btn" data-r="0">Fermer</button>';
        copy(r.url);
      } catch (err) {
        const p = d.querySelector('.cl-err'); p.hidden = false;
        p.innerHTML = /NEED_ACCOUNT|compte Fabro/.test(err.message) ? 'Il faut un compte Fabro pour publier. <a href="#" data-cloud="signin">Se connecter</a> ou <a href="#" data-cloud="signup">créer un compte</a>.' : esc(err.message);
        go.disabled = false; go.textContent = 'Créer le lien';
      }
    };
  }
  const copy = (u) => { navigator.clipboard.writeText(u).then(() => notice('Lien copié.'), () => notice(u)); };
  function repaint() {
    document.querySelectorAll('.pop .cloud').forEach((el) => { el.outerHTML = box(false); });
    if (window.FabroSettings && window.FabroSettings.tab && window.FabroSettings.tab() === 'account' && document.getElementById('sbody')) window.FabroSettings.refresh();
  }

  document.addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('[data-cloud-pub]'); if (!t) return; e.preventDefault(); share(t.dataset.cloudPub, t.dataset.id, t.dataset.name); });
  document.addEventListener('click', async (e) => {
    const t = e.target.closest && e.target.closest('[data-cloud]'); if (!t) return;
    e.preventDefault(); e.stopPropagation();
    const a = t.dataset.cloud;
    if (a === 'signin' || a === 'signup') { const sc = t.closest('.scrim'); if (sc && sc.querySelector('.cl-form')) sc.remove(); document.querySelectorAll('.pop').forEach((p) => p.remove()); return signDialog(a); }
    if (a === 'signout') { me = await fabro.invoke('cloud:signout').catch(() => me); notice('Déconnecté.'); return repaint(); }
    if (a === 'copy') return copy(t.dataset.url);
    if (a === 'unshare') { await fabro.invoke('share:remove', t.dataset.id).catch((err) => notice(err.message)); const sc = t.closest('.scrim'); if (sc) sc.remove(); notice('Lien retiré.'); return fillShares(); }
    if (a === 'shares') { document.querySelectorAll('.pop').forEach((p) => p.remove()); window.FabroSettings && window.FabroSettings.open('account'); return UI().go && UI().go('settings'); }
    if (a === 'delete') {
      const pw = prompt('Supprimer ton compte Fabro et toutes tes publications. Tape ton mot de passe pour confirmer.'); if (!pw) return;
      try { me = await fabro.invoke('cloud:delete', pw); notice('Compte Fabro supprimé.'); repaint(); } catch (err) { notice(err.message); }
    }
  }, true);

  window.FabroCloud = { refresh, box, fillShares, share, signDialog, user: () => me.user };
  if (window.fabro && fabro.invoke) setTimeout(refresh, 1500);
})();
