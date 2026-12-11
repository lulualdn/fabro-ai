// Fabro — design des pages générées par l'IA. Un petit modèle n'invente pas un style : Fabro choisit une direction
// adaptée au sujet (palette, polices, une idée forte) et la donne au modèle comme plan ; puis un détecteur relit la page
// (règles fixes, sans IA, inspirées d'Impeccable et de la skill frontend-design) et le modèle corrige (2 tours au plus).

// Chaque direction : des couleurs qui vont ensemble, une police de titre avec du caractère, une idée qui rend la page
// mémorable. Les polices viennent de Google Fonts, avec une police système de repli (la page marche hors ligne).
const DIRECTIONS = [
  { id: 'tableau', name: 'Tableau noir', k: /\b(classe|élève|eleve|école|ecole|prof|cours|leçon|lecon|exercice|quiz|révision|revision|tirage|dictée|dictee|maths?|mots?)\b/i,
    c: { bg: '#123A2F', surface: '#18493B', ink: '#F3F0E6', muted: '#B9C4B6', accent: '#F2C14E', accent2: '#E9876B' }, display: 'Fraunces', dispFb: 'Georgia, serif', body: 'Nunito', bodyFb: 'system-ui, sans-serif',
    idea: 'Une ardoise d\'école : texte à la craie (couleur crème), titres en italique, cadre en bois brun #8A5A36 autour de la zone principale, boutons comme des étiquettes jaunes.' },
  { id: 'journal', name: 'Journal', k: /\b(article|actualité|actualite|news|journal|blog|chronique|édito|edito|histoire|récit|recit|lettre)\b/i,
    c: { bg: '#F7F6F2', surface: '#FFFFFF', ink: '#141414', muted: '#5E5E5E', accent: '#C8102E', accent2: '#1D3557' }, display: 'Playfair Display', dispFb: 'Georgia, serif', body: 'Source Serif 4', bodyFb: 'Georgia, serif',
    idea: 'Une une de journal : grand titre serré, colonnes, filets noirs fins entre les blocs, une seule couleur vive (rouge) pour les rubriques.' },
  { id: 'atelier', name: 'Atelier', k: /\b(recette|cuisine|plat|menu|restaurant|boulangerie|café|cafe|jardin|bricolage|artisan|fait main)\b/i,
    c: { bg: '#FBF7EF', surface: '#FFFFFF', ink: '#2B2118', muted: '#7A6A58', accent: '#2F6B4F', accent2: '#D9822B' }, display: 'Young Serif', dispFb: 'Georgia, serif', body: 'Work Sans', bodyFb: 'system-ui, sans-serif',
    idea: 'Un carnet d\'atelier : étapes numérotées en gros chiffres verts, ingrédients ou matériaux en liste à cocher, photos ou formes aux coins légèrement arrondis.' },
  { id: 'console', name: 'Console', k: /\b(code|dev|api|serveur|terminal|commande|script|logs?|technique|réseau|reseau|hack|cyber)\b/i,
    c: { bg: '#0E1116', surface: '#161B22', ink: '#E6EDF3', muted: '#8B949E', accent: '#7EE787', accent2: '#79C0FF' }, display: 'JetBrains Mono', dispFb: 'ui-monospace, Consolas, monospace', body: 'IBM Plex Sans', bodyFb: 'system-ui, sans-serif',
    idea: 'Un terminal soigné : titres en police à chasse fixe, invite « > » verte devant les sections, blocs de code nets, une grille fine en fond.' },
  { id: 'dashboard', name: 'Tableau de bord', k: /\b(dashboard|tableau de bord|statistiques?|stats|kpi|chiffres|ventes|budget|dépenses|depenses|finance|suivi|graphique)\b/i,
    c: { bg: '#F4F5F7', surface: '#FFFFFF', ink: '#111827', muted: '#6B7280', accent: '#2457D6', accent2: '#0F9D74' }, display: 'Space Grotesk', dispFb: 'system-ui, sans-serif', body: 'Inter Tight', bodyFb: 'system-ui, sans-serif',
    idea: 'Un tableau de bord dense et calme : gros chiffres en tête, petites étiquettes grises au-dessus, graphiques simples en SVG, alignement sur une grille stricte.' },
  { id: 'jeu', name: 'Arcade', k: /\b(jeu|game|score|niveau|arcade|pixel|joueur|partie|défi|defi|puzzle|memory)\b/i,
    c: { bg: '#1B1140', surface: '#2A1B5E', ink: '#FFF7E8', muted: '#B8AEDB', accent: '#FFD23F', accent2: '#FF5D8F' }, display: 'Press Start 2P', dispFb: 'ui-monospace, monospace', body: 'Rubik', bodyFb: 'system-ui, sans-serif',
    idea: 'Une borne d\'arcade : titre pixelisé, score en gros en haut, boutons épais avec une ombre pleine décalée (pas floue), effets courts au clic.' },
  { id: 'nature', name: 'Nature', k: /\b(nature|plante|animal|animaux|forêt|foret|randonnée|randonnee|voyage|montagne|mer|écologie|ecologie|climat|météo|meteo)\b/i,
    c: { bg: '#EEF2EA', surface: '#FBFCF8', ink: '#1E2A1F', muted: '#5C6B5C', accent: '#3E7C4A', accent2: '#C98B2E' }, display: 'Bricolage Grotesque', dispFb: 'system-ui, sans-serif', body: 'Figtree', bodyFb: 'system-ui, sans-serif',
    idea: 'Un guide de terrain : fiches avec étiquette de catégorie, couleurs de feuille et de terre, une carte ou une frise si c\'est utile, beaucoup d\'air.' },
  { id: 'luxe', name: 'Éditorial chic', k: /\b(mode|luxe|parfum|bijou|hôtel|hotel|mariage|événement|evenement|invitation|portfolio|galerie|photo)\b/i,
    c: { bg: '#F5F1EC', surface: '#FFFFFF', ink: '#1A1A1A', muted: '#77706A', accent: '#1A1A1A', accent2: '#A6845B' }, display: 'Cormorant Garamond', dispFb: 'Georgia, serif', body: 'Manrope', bodyFb: 'system-ui, sans-serif',
    idea: 'Un magazine haut de gamme : très grand titre fin, petites capitales espacées pour les rubriques, images larges, presque pas de couleur.' },
  { id: 'enfant', name: 'Récré', k: /\b(enfant|maternelle|primaire|coloriage|anniversaire|conte|jouet|bébé|bebe|famille)\b/i,
    c: { bg: '#FFF8E7', surface: '#FFFFFF', ink: '#2A2342', muted: '#6E6787', accent: '#FF6B4A', accent2: '#3BA3E8' }, display: 'Baloo 2', dispFb: 'system-ui, sans-serif', body: 'Nunito', bodyFb: 'system-ui, sans-serif',
    idea: 'Une cour de récré : formes rondes, gros boutons faciles à toucher, couleurs franches mais deux au plus par écran, texte court et grand.' },
  { id: 'sante', name: 'Clinique', k: /\b(santé|sante|médecin|medecin|sport|fitness|nutrition|sommeil|bien-être|bien-etre|yoga|méditation|meditation)\b/i,
    c: { bg: '#F2F7F7', surface: '#FFFFFF', ink: '#0F2A2E', muted: '#557074', accent: '#0F8B8D', accent2: '#E07A5F' }, display: 'Outfit', dispFb: 'system-ui, sans-serif', body: 'Outfit', bodyFb: 'system-ui, sans-serif',
    idea: 'Calme et précis : une seule colonne lisible, chiffres clés dans des pastilles, progression en anneau ou en barre, rien qui clignote.' },
  { id: 'brutal', name: 'Affiche', k: /\b(affiche|poster|festival|concert|musique|manifeste|campagne|promo|soldes|lancement)\b/i,
    c: { bg: '#F1EDE4', surface: '#FFFFFF', ink: '#111111', muted: '#444444', accent: '#FF4F00', accent2: '#2B59FF' }, display: 'Archivo Black', dispFb: 'Impact, sans-serif', body: 'Archivo', bodyFb: 'system-ui, sans-serif',
    idea: 'Une affiche : typographie énorme qui déborde presque, bordures noires épaisses, blocs de couleur pleins, aucune ombre floue.' },
  { id: 'outil', name: 'Outil sobre', k: /./,
    c: { bg: '#F6F7F9', surface: '#FFFFFF', ink: '#1A2030', muted: '#586174', accent: '#4A66A0', accent2: '#2F6B59' }, display: 'Bricolage Grotesque', dispFb: 'system-ui, sans-serif', body: 'Instrument Sans', bodyFb: 'system-ui, sans-serif',
    idea: 'Un outil bien fait : une zone principale évidente, les actions groupées au même endroit, des états clairs (vide, en cours, fini), titres avec du caractère.' },
];

const WANTS_PAGE = /\b(page|site|app|appli|application|outil|jeu|landing|html|interface|formulaire|calculatrice|minuteur|tirage|générateur|generateur|quiz|tableau de bord|dashboard|portfolio)\b/i;

function pick(text) {
  const t = String(text || '');
  // Au hasard parmi les directions qui collent au sujet, pour ne pas faire toujours la même page.
  const hits = DIRECTIONS.filter((d) => d.id !== 'outil' && d.k.test(t));
  return hits.length ? hits[Math.floor(Math.random() * hits.length)] : DIRECTIONS[DIRECTIONS.length - 1];
}

const fontsLink = (d) => `https://fonts.googleapis.com/css2?family=${[...new Set([d.display, d.body])].map((f) => f.replace(/ /g, '+') + ':wght@400;600;700').join('&family=')}&display=swap`;

// Le plan donné au modèle (dans la note qui précède le dernier message : le prompt système reste stable).
function promptFor(text) {
  if (!WANTS_PAGE.test(String(text || ''))) return null;
  const d = pick(text);
  return { direction: d, text: `Plan de design pour la page (type page) — direction « ${d.name} » :
- Idée : ${d.idea}
- Couleurs (utilise ces variables CSS, déjà définies) : var(--bg) ${d.c.bg} fond, var(--surface) ${d.c.surface}, var(--ink) ${d.c.ink} texte, var(--muted) ${d.c.muted}, var(--accent) ${d.c.accent}, var(--accent2) ${d.c.accent2}.
- Polices (déjà chargées) : titres var(--font-display) « ${d.display} », texte var(--font-body) « ${d.body} ».
- À éviter : émoji dans les titres, carte blanche centrée avec une barre de couleur en haut, boutons vert/rouge par défaut, dégradés décoratifs, texte « -- … -- » ou « Lorem ipsum », tout centré.
- La page doit marcher toute seule (HTML complet, CSS et JS dans la page), être lisible sur téléphone, et chaque bouton doit faire quelque chose.` };
}

// Ajouté en tête du <head> : les variables et les polices. Le CSS du modèle vient après et garde la main.
function inject(html, d) {
  if (!d || /id="fabro-design"/.test(html)) return html;
  const base = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="${fontsLink(d)}">
<style id="fabro-design">:root{--bg:${d.c.bg};--surface:${d.c.surface};--ink:${d.c.ink};--muted:${d.c.muted};--accent:${d.c.accent};--accent2:${d.c.accent2};--font-display:"${d.display}",${d.dispFb};--font-body:"${d.body}",${d.bodyFb}}
html{background:var(--bg);color:var(--ink);font-family:var(--font-body);line-height:1.5}h1,h2,h3{font-family:var(--font-display);line-height:1.1}button{font:inherit;cursor:pointer}</style>`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + base);
  return base + html;
}

// ─────────────── Détecteur : des règles fixes, chacune avec le correctif à demander ───────────────
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const RULES = [
  { id: 'emoji-titre', test: (h) => [...h.matchAll(/<(h1|h2|title)[^>]*>([\s\S]*?)<\/\1>/gi)].some((m) => EMOJI.test(m[2])), fix: 'Enlève les émoji des titres (h1, h2, title).' },
  { id: 'trop-emoji', test: (h) => (h.replace(/<script[\s\S]*?<\/script>/gi, '').match(new RegExp(EMOJI.source, 'gu')) || []).length > 4, fix: 'Il y a trop d\'émoji : garde-en deux au plus, ou remplace-les par des icônes SVG simples.' },
  { id: 'barre-haut', test: (h) => /border-top\s*:\s*\d+px\s+solid/i.test(h) && /(margin\s*:\s*[^;]*auto|justify-content\s*:\s*center)/i.test(h), fix: 'Supprime la barre de couleur en haut de la carte centrée : trouve une mise en page qui suit la direction de design.' },
  { id: 'couleurs-defaut', test: (h) => /#(4caf50|28a745|f44336|dc3545|007bff|2196f3|17a2b8|ffc107|6c757d|667eea|764ba2)\b/i.test(h), fix: 'Remplace les couleurs par défaut (vert/rouge/bleu de Bootstrap, violet #667eea…) par var(--accent) et var(--accent2).' },
  { id: 'degrade', test: (h) => /(background(-image)?\s*:[^;]*linear-gradient\([^)]*(#667eea|#764ba2|purple|violet|#8e2de2|#4a00e0|#a18cd1))/i.test(h) || (h.match(/linear-gradient/gi) || []).length > 2, fix: 'Supprime les dégradés décoratifs : fonds pleins var(--bg) et var(--surface).' },
  { id: 'police-defaut', test: (h) => [...h.matchAll(/font-family\s*:\s*([^;}"]+)/gi)].some((m) => !/var\(/.test(m[1]) && m[1].split(',').every((f) => /^\s*['"]?(arial|helvetica( neue)?|verdana|tahoma|times( new roman)?|sans-serif|serif|segoe ui|roboto|inter|system-ui|-apple-system|blinkmacsystemfont)['"]?\s*$/i.test(f))), fix: 'N\'impose pas Arial/Helvetica/sans-serif : utilise var(--font-display) pour les titres et var(--font-body) pour le texte.' },
  { id: 'creme-terracotta', test: (h) => /#(f4f1ea|faf9f5|d97757|cc785c)\b/i.test(h), fix: 'La palette crème + terre cuite fait « généré par IA » : utilise les couleurs de la direction.' },
  { id: 'placeholder', test: (h) => /(^|\s)--\s*[A-ZÀ-Üa-zà-ü][^<>\n]{2,40}\s*--(\s|$)|lorem ipsum/i.test(h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/gi, ' ')), fix: 'Remplace les textes de remplissage (« -- … -- », lorem ipsum) par un vrai état vide utile, par exemple une phrase qui dit quoi faire.' },
  { id: 'tout-centre', test: (h) => /body\s*{[^}]*text-align\s*:\s*center/i.test(h), fix: 'Ne centre pas tout le texte du body : aligne à gauche, centre seulement ce qui doit l\'être.' },
  { id: 'viewport', test: (h) => /<html/i.test(h) && !/name=["']viewport/i.test(h), fix: 'Ajoute <meta name="viewport" content="width=device-width,initial-scale=1">.' },
  { id: 'alert', test: (h) => /\balert\s*\(/.test(h), fix: 'Remplace alert() par un message affiché dans la page.' },
  { id: 'ombre-partout', test: (h) => (h.match(/box-shadow\s*:\s*0\s+\d+px\s+\d+px\s+rgba\(0,\s*0,\s*0/gi) || []).length > 3, fix: 'Trop d\'ombres grises floues identiques : garde la profondeur pour un ou deux éléments.' },
  { id: 'vide', test: (h) => h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/gi, '').trim().length < 40, fix: 'La page est presque vide : ajoute le contenu demandé.' },
];
// Règles qui dépendent de la demande : la page doit faire ce qu'on a demandé.
const TEXT = (h) => h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/gi, '\n');
const ASK_RULES = [
  { id: 'markdown', test: (h) => /^\s*(#{1,4}\s|\*\*[^*]+\*\*|[-*]\s\*\*)/m.test(TEXT(h)), fix: 'Il reste du Markdown (« # », « ** ») dans la page : remplace-le par de vraies balises HTML (h1, strong…).' },
  { id: 'saisie', test: (h, ask) => /\b(colle|coller|saisi|saisir|entre|entrer|tape|taper|écri[st]|ajoute|liste de|formulaire|calcul)/i.test(ask) && !/<(textarea|input|select)\b|contenteditable/i.test(h), fix: 'La demande parle d\'entrer ou de coller des données : ajoute le champ (textarea ou input) avec une étiquette claire, et branche-le au code.' },
  { id: 'boutons-morts', test: (h) => /<button\b/i.test(h) && !/addEventListener|onclick\s*=|\.onclick\b|onsubmit/i.test(h), fix: 'Les boutons ne font rien : ajoute le JavaScript qui les fait marcher (addEventListener).' },
];
function audit(html, ask = '') { const h = String(html || ''); return [...RULES, ...ASK_RULES].filter((r) => { try { return r.test(h, String(ask || '')); } catch { return false; } }).map((r) => ({ id: r.id, fix: r.fix })); }

// Après la réponse : pour chaque page HTML, injecte la direction, relit, et fait corriger (2 tours au plus).
async function polish(content, { port, signal, emit = () => {}, direction = null, ask = '', complete, maxRounds = 2, maxTokens = 6000 }) {
  const re = /<artefact\b([^>]*)>([\s\S]*?)(?:<\/artefact>|$)/i;
  const m = re.exec(content || ''); if (!m) return { content, issues: [] };
  const attrs = m[1]; let body = m[2];
  const isHtml = /type\s*=\s*"(page|app|html)"/i.test(attrs) || /^\s*(```html\s*)?<(!doctype|html)/i.test(body);
  if (!isHtml) return { content, issues: [] };
  body = body.replace(/^\s*```[a-z]*\n?/i, '').replace(/\n?```\s*$/, '').trim();
  direction = direction || pick(attrs + ' ' + body.slice(0, 600));
  let issues = audit(body, ask); const first = issues.map((i) => i.id);
  for (let round = 0; round < maxRounds && issues.length; round++) {
    emit({ status: 'reviewing', review: { round: round + 1, issues: issues.map((i) => i.id) } });
    const r = await complete(port, { signal, temperature: 0.3, maxTokens, messages: [
      { role: 'system', content: 'Tu corriges une page HTML. Renvoie la page complète corrigée, entre <page> et </page>, sans rien d\'autre. Garde tout ce qui marche.' + (direction ? `\nDirection de design : ${direction.name}. ${direction.idea} Couleurs : var(--bg), var(--surface), var(--ink), var(--muted), var(--accent), var(--accent2). Polices : var(--font-display), var(--font-body).` : '') },
      { role: 'user', content: `${ask ? 'Demande de départ : ' + String(ask).slice(0, 600) + '\n\n' : ''}Points à corriger :\n${issues.map((i) => '- ' + i.fix).join('\n')}\n\n<page>\n${body}\n</page>` }] });
    const out = /<page>([\s\S]*?)(<\/page>|$)/i.exec(r.text || '');
    const next = (out ? out[1] : r.text || '').replace(/^\s*```[a-z]*\n?/i, '').replace(/\n?```\s*$/, '').trim();
    if (!/<(html|body|div|main)/i.test(next) || next.length < body.length * 0.4) break; // réponse cassée : on garde la page d'avant
    const left = audit(next, ask);
    if (left.length > issues.length) break;
    body = next; issues = left;
  }
  body = inject(body, direction);
  return { content: content.replace(re, `<artefact${attrs}>\n${body}\n</artefact>`), issues: first, left: issues.map((i) => i.id) };
}

module.exports = { DIRECTIONS, pick, promptFor, inject, audit, polish, WANTS_PAGE };
