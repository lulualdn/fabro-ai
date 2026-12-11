// Fabro — navigateur de l'IA (modes Agent). La page s'affiche en direct dans le panneau de droite ; l'IA lit le texte
// et une liste d'éléments numérotés, puis clique ou remplit par numéro. Réglage : settings.browser.agent (activé par défaut).
const store = require('./store');

const fmt = (r) => {
  if (!r || typeof r !== 'object') return String(r);
  if (Array.isArray(r)) return r.length ? r.map((x, i) => `${i + 1}. …${x}…`).join('\n') : 'Rien trouvé sur la page.';
  const els = (r.elements || []).map((e) => `[${e.id}] ${e.tag}${e.type ? ':' + e.type : ''}${e.text ? ' « ' + e.text + ' »' : ''}${e.href && !e.text ? ' ' + e.href : ''}`).join('\n');
  return `Page : ${r.title || ''}\nAdresse : ${r.url}\nPosition : ${r.scroll}/${r.height} px\n\n${r.text || ''}\n\nÉléments (utilise leur numéro pour cliquer ou écrire) :\n${els || '(aucun)'}`;
};
const S = (props, req = []) => ({ type: 'object', properties: props, required: req });
const TOOLS = [
  { name: 'navigateur.ouvrir', description: 'Ouvre une adresse web dans le navigateur de Fabro (visible par l\'utilisateur) et renvoie le texte et les éléments numérotés. Pour les pages qui demandent de cliquer, remplir un formulaire ou se connecter.', schema: S({ url: { type: 'string' } }, ['url']), op: 'open' },
  { name: 'navigateur.lire', description: 'Relit la page ouverte (texte + éléments numérotés).', schema: S({}), op: 'read' },
  { name: 'navigateur.cliquer', description: 'Clique sur un élément de la page par son numéro.', schema: S({ id: { type: 'number' } }, ['id']), op: 'click' },
  { name: 'navigateur.ecrire', description: 'Écrit du texte dans un champ par son numéro ; submit=true pour valider (Entrée).', schema: S({ id: { type: 'number' }, text: { type: 'string' }, submit: { type: 'boolean' } }, ['id', 'text']), op: 'type' },
  { name: 'navigateur.defiler', description: 'Fait défiler la page (dy en pixels, négatif pour remonter).', schema: S({ dy: { type: 'number' } }), op: 'scroll' },
  { name: 'navigateur.chercher', description: 'Cherche un texte dans la page ouverte et renvoie les passages.', schema: S({ text: { type: 'string' } }, ['text']), op: 'find' },
  { name: 'navigateur.retour', description: 'Revient à la page précédente.', schema: S({}), op: 'back' },
];
const enabled = () => ((store.getSettings().browser || {}).agent !== false);
const tools = () => (enabled() ? TOOLS.map(({ name, description, schema }) => ({ name, description, schema })) : []);
const has = (n) => enabled() && TOOLS.some((t) => t.name === n);
async function call(name, args = {}) {
  const t = TOOLS.find((x) => x.name === name); if (!t) throw new Error('Outil navigateur inconnu : ' + name);
  const a = { ...args }; if (t.op === 'open' && a.url && !/^https?:\/\//i.test(a.url)) a.url = 'https://' + a.url;
  return fmt(await self.host.call('web.' + t.op, a));
}
module.exports = { tools, has, call };
