// design.js : le détecteur repère une page « générée par IA » typique et laisse passer une page soignée.
const assert = require('assert');
const d = require('../web/core/design');
const ugly = `<!DOCTYPE html><html><head><title>🧠 Le Tirage Aléatoire de Mots</title><style>
body{font-family:Arial,sans-serif;background:#f0f2f5;display:flex;justify-content:center;text-align:center}
.card{background:#fff;border-top:6px solid #007bff;margin:40px auto;box-shadow:0 4px 6px rgba(0,0,0,0.1)}
.ok{background:#4CAF50}.ko{background:#f44336}</style></head><body><div class="card"><h1>🧠 Le Tirage Aléatoire de Mots</h1>
<p id="w">-- Attente de mots --</p><button class="ok" onclick="alert('Tiré !')">Tirer</button><button class="ko">Effacer</button></div></body></html>`;
const ids = d.audit(ugly, 'je colle une liste de mots').map((x) => x.id);
assert(d.audit('<html><body><p># Titre</p><button>Go</button></body></html>', 'colle tes mots').map((x) => x.id).join() .includes('markdown'));
for (const want of ['saisie', 'emoji-titre', 'barre-haut', 'couleurs-defaut', 'police-defaut', 'placeholder', 'tout-centre', 'viewport', 'alert']) assert(ids.includes(want), 'manque ' + want + ' : ' + ids);
const good = require('fs').readFileSync(require('path').join(__dirname, '../maquettes/v4/tirage.html'), 'utf8').replace(/<head>/i, '<head><meta name="viewport" content="width=device-width,initial-scale=1">') + '<script>document.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {}));</script>';
const g = d.audit(good).map((x) => x.id); assert.deepStrictEqual(g, [], 'maquette signalée : ' + g);
// CSS variables are not placeholders
assert(!d.audit('<html><head><meta name="viewport" content="x"></head><body><p style="color:var(--accent);background:var(--bg)">Bonjour tout le monde, voici une vraie page avec du texte.</p></body></html>').some((x) => x.id === 'placeholder'));
// directions
assert.strictEqual(d.pick('un tirage au sort de mots pour ma classe').id, 'tableau');
assert.strictEqual(d.pick('un tableau de bord de mes dépenses').id, 'dashboard');
assert.strictEqual(d.promptFor('bonjour ça va ?'), null);
assert(d.promptFor('fais-moi une page pour mon club de foot').text.includes('var(--accent)'));
assert(d.inject('<html><head></head><body>x</body></html>', d.DIRECTIONS[0]).includes('id="fabro-design"'));
// polish : one fix round with a fake model that returns a clean page
(async () => {
  const fixed = good;
  const r = await d.polish(`Voici :\n<artefact type="page" titre="Tirage">\n${ugly}\n</artefact>`, { port: 0, complete: async () => ({ text: `<page>${fixed}</page>` }) });
  assert(r.issues.length >= 6 && r.left.length === 0, JSON.stringify(r));
  assert(r.content.includes('fabro-design') && r.content.includes('</artefact>'));
  // broken model answer: the page is kept
  const r2 = await d.polish(`<artefact type="page">${ugly}</artefact>`, { port: 0, complete: async () => ({ text: 'désolé' }) });
  assert(r2.content.includes('Tirage Aléatoire'));
  console.log('design-test: ok (' + ids.length + ' règles sur la page moche)');
})().catch((e) => { console.error(e); process.exit(1); });
