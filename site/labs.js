// Fabro Labs (labs.html, labs-<slug>.html, labs-experiments.html): a site of its own inside the website, with its
// own top bar and a blueprint look on the same greys. Articles: site/content/labs/<slug>.{en,fr}.md with a header
// (date, tags, summary). Rendered with the main layout in "labs" mode.
const fs = require('fs');
const path = require('path');

module.exports = function labsPages({ layout, esc, ic, marked, CONTENT, REPO }) {
  const dir = path.join(CONTENT, 'labs');
  const B = (en, fr, tag = 'span', attrs = '') => `<${tag} data-lang="en"${attrs ? ' ' + attrs : ''}>${en}</${tag}><${tag} data-lang="fr" hidden${attrs ? ' ' + attrs : ''}>${fr}</${tag}>`;
  const front = (src) => {
    const m = String(src).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/); if (!m) return { meta: {}, body: src };
    const meta = {}; for (const l of m[1].split(/\r?\n/)) { const k = l.match(/^(\w+):\s*(.*)$/); if (k) meta[k[1]] = k[2].trim(); }
    return { meta, body: m[2] };
  };
  const slugify = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  function render(md) {
    const toc = [];
    const html = marked.parse(md.replace(/^#\s+.+\n/, ''), { gfm: true })
      .replace(/<h2>(.*?)<\/h2>/g, (_, t) => { const id = slugify(t.replace(/<[^>]+>/g, '')); toc.push({ id, t }); return `<h2 id="${id}">${t}</h2>`; })
      .replace(/<a href="(https?:)/g, '<a rel="noopener" href="$1');
    return { html, toc };
  }
  const posts = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => /\.en\.md$/.test(f)).map((f) => {
    const slug = f.replace(/\.en\.md$/, '');
    const en = front(fs.readFileSync(path.join(dir, f), 'utf8'));
    const frF = path.join(dir, slug + '.fr.md'); const fr = fs.existsSync(frF) ? front(fs.readFileSync(frF, 'utf8')) : en;
    const title = (x) => (x.body.match(/^#\s+(.+)$/m) || [])[1] || slug;
    const words = en.body.split(/\s+/).length;
    return { slug, date: en.meta.date || '', min: Math.max(1, Math.round(words / 220)),
      en: { title: title(en), summary: en.meta.summary || '', tags: (en.meta.tags || '').split(',').map((s) => s.trim()).filter(Boolean), ...render(en.body) },
      fr: { title: title(fr), summary: fr.meta.summary || '', tags: (fr.meta.tags || '').split(',').map((s) => s.trim()).filter(Boolean), ...render(fr.body) } };
  }).sort((a, b) => (b.date > a.date ? 1 : -1));
  const day = (d, fr) => { try { return new Date(d).toLocaleDateString(fr ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return d; } };
  const card = (p, i) => `<a class="bp-card" href="labs-${p.slug}.html"><span class="bp-no mono">${String(i + 1).padStart(2, '0')}</span>
    <span class="bp-meta mono">${B(`${esc(day(p.date))} · ${p.min} min`, `${esc(day(p.date, true))} · ${p.min} min`)}</span>
    ${B(esc(p.en.title), esc(p.fr.title), 'h3')}${B(esc(p.en.summary), esc(p.fr.summary), 'p')}
    <span class="bp-tags">${B(p.en.tags.map((t) => `<i>${esc(t)}</i>`).join(''), p.fr.tags.map((t) => `<i>${esc(t)}</i>`).join(''))}</span></a>`;

  const EXPERIMENTS = [
    ['Workshop', 'Atelier', 'A container per project (Podman or Docker): the AI installs, runs and tests a whole app without touching your system. Preview ports 3000, 5173, 8000 and 8080.', 'Un conteneur par projet (Podman ou Docker) : l’IA installe, lance et teste une app entière sans toucher à ton système. Ports d’aperçu 3000, 5173, 8000 et 8080.', 'Settings → Labs', 'Réglages → Labs'],
    ['Engine arena', 'Arène des moteurs', 'Per model, Fabro races llama.cpp (alone, MTP, n-gram, DFlash) against ik_llama.cpp, MLX, LiteRT-LM and Strata when installed: speed, first word, long prompt, 6 quality checks. The fastest that keeps quality wins; llama.cpp takes over if it fails.', 'Pour chaque modèle, Fabro fait courir llama.cpp (seul, MTP, n-gram, DFlash) contre ik_llama.cpp, MLX, LiteRT-LM et Strata s’ils sont installés : vitesse, premier mot, long texte, 6 vérifications de qualité. Le plus rapide à qualité égale gagne ; llama.cpp reprend la main s’il échoue.', 'Models and engines', 'Modèles et moteurs'],
    ['Computer use', 'Contrôle de l’ordinateur', 'The AI sees the screen and clicks for you. A stop pill at the top of the screen, a global shortcut (Ctrl+Alt+Esc) and a tray entry stop it at any time.', 'L’IA voit l’écran et clique pour toi. Une pastille d’arrêt en haut de l’écran, un raccourci global (Ctrl+Alt+Échap) et une entrée dans la barre des tâches l’arrêtent à tout moment.', 'Ask: “use my computer to…”', 'Demande : « utilise mon ordinateur pour… »'],
    ['Maps', 'Cartes', 'Places and routes on an open-source map with no API key: MapLibre and OpenFreeMap for the map, Photon for search, OSRM for car, bike and foot routes.', 'Lieux et itinéraires sur une carte open source sans clé API : MapLibre et OpenFreeMap pour la carte, Photon pour la recherche, OSRM pour la voiture, le vélo et la marche.', 'Ask for a route', 'Demande un itinéraire'],
    ['Knowledge', 'Knowledge', 'Guides the AI writes once, with your yes, and reads level by level so they fit small contexts.', 'Des guides que l’IA écrit une fois, avec ton oui, et lit niveau par niveau pour tenir dans de petits contextes.', 'Read the article', 'Lire l’article'],
  ];

  function home() {
    return layout({ site: 'labs', page: 'labs', file: 'labs', section: 'labs', title: 'Fabro Labs', desc: 'How Fabro is built: research notes, experiments and what we learned.', body: `
<section class="bp-hero"><div class="wrap">
  <p class="bp-label mono">FABRO / LABS · REV ${new Date().toISOString().slice(0, 10)}</p>
  <h1>Fabro Labs</h1>
  ${B('How Fabro is built. Research notes, experiments that may become features, and what we learned on the way, with the numbers and the code.', 'Comment Fabro est construit. Des notes de recherche, des expériences qui deviendront peut-être des fonctions, et ce qu’on a appris en chemin, avec les chiffres et le code.', 'p', 'class="lead"')}
</div></section>
<section class="bp-sec" id="articles"><div class="wrap">
  <div class="bp-head"><span class="mono">A</span>${B('Articles', 'Articles', 'h2')}</div>
  <div class="bp-grid">${posts.map(card).join('') || B('No article yet.', 'Pas encore d’article.', 'p', 'class="hint"')}</div>
</div></section>
<section class="bp-sec"><div class="wrap">
  <div class="bp-head"><span class="mono">B</span>${B('Experiments', 'Expériences', 'h2')}<a class="bp-more" href="labs-experiments.html">${B('All experiments', 'Toutes les expériences')}${ic('right')}</a></div>
  <ul class="bp-list">${EXPERIMENTS.slice(0, 3).map(([en, fr, den, dfr]) => `<li>${B(esc(en), esc(fr), 'b')}${B(esc(den), esc(dfr), 'span')}</li>`).join('')}</ul>
</div></section>
<section class="bp-sec"><div class="wrap bp-about">
  <div class="bp-head"><span class="mono">C</span>${B('About Labs', 'À propos de Labs', 'h2')}</div>
  ${B('Labs is where we write down how things work inside Fabro, honestly: what we tried, what failed and why we changed it. Every article points to the code. If you see a mistake, open an issue or a pull request.', 'Labs, c’est l’endroit où on écrit comment les choses marchent dans Fabro, honnêtement : ce qu’on a essayé, ce qui a raté et pourquoi on l’a changé. Chaque article renvoie au code. Si tu vois une erreur, ouvre une issue ou une pull request.', 'p')}
  <p><a class="btn" href="https://github.com/${REPO}">GitHub${ic('right')}</a></p>
</div></section>` });
  }

  function article(p, i) {
    const prev = posts[i + 1], next = posts[i - 1];
    const side = (x) => `<nav class="bp-toc" aria-label="Contents"><p class="mono">${x === p.fr ? 'SOMMAIRE' : 'CONTENTS'}</p>${x.toc.map((h) => `<a href="#${h.id}">${h.t}</a>`).join('')}</nav>`;
    const body = (x, fr) => `<div data-lang="${fr ? 'fr' : 'en'}"${fr ? ' hidden' : ''}>
      <header class="bp-art-head"><p class="bp-label mono">${fr ? 'ARTICLE' : 'ARTICLE'} ${String(posts.length - i).padStart(2, '0')} · ${esc(day(p.date, fr))} · ${p.min} MIN</p><h1>${esc(x.title)}</h1><p class="lead">${esc(x.summary)}</p><p class="bp-tags">${x.tags.map((t) => `<i>${esc(t)}</i>`).join('')}</p></header>
      <div class="bp-art">${side(x)}<article class="prose">${x.html}</article></div></div>`;
    return layout({ site: 'labs', page: 'labs', file: 'labs-' + p.slug, section: 'labs', title: p.en.title + ' · Fabro Labs', desc: p.en.summary, body: `
<div class="wrap">${body(p.en, false)}${body(p.fr, true)}
  <nav class="bp-pn">${prev ? `<a href="labs-${prev.slug}.html"><span class="mono">←</span>${B(esc(prev.en.title), esc(prev.fr.title))}</a>` : '<span></span>'}${next ? `<a href="labs-${next.slug}.html">${B(esc(next.en.title), esc(next.fr.title))}<span class="mono">→</span></a>` : `<a href="labs.html">${B('All articles', 'Tous les articles')}<span class="mono">→</span></a>`}</nav>
</div>` });
  }

  function experiments() {
    return layout({ site: 'labs', page: 'labs', file: 'labs-experiments', section: 'labs-experiments', title: 'Experiments · Fabro Labs', desc: 'Experimental features in Fabro and where to find them.', body: `
<section class="bp-hero"><div class="wrap"><p class="bp-label mono">FABRO / LABS / EXPERIMENTS</p>${B('Experiments', 'Expériences', 'h1')}
  ${B('Features that work but are still young. They may change, and some are off until you turn them on.', 'Des fonctions qui marchent mais sont encore jeunes. Elles peuvent changer, et certaines sont coupées tant que tu ne les actives pas.', 'p', 'class="lead"')}</div></section>
<section class="bp-sec"><div class="wrap"><div class="bp-grid">${EXPERIMENTS.map(([en, fr, den, dfr, wen, wfr], i) => `<div class="bp-card"><span class="bp-no mono">${String(i + 1).padStart(2, '0')}</span>${B(esc(en), esc(fr), 'h3')}${B(esc(den), esc(dfr), 'p')}<span class="bp-meta mono">${B(esc(wen), esc(wfr))}</span></div>`).join('')}</div></div></section>` });
  }

  const pages = { labs: home(), 'labs-experiments': experiments() };
  posts.forEach((p, i) => { pages['labs-' + p.slug] = article(p, i); });
  return pages;
};
