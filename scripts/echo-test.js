// Boucle Écho, the parts that don't need a model: JSON parsing of small-model replies and the code checks.
const assert = require('assert');
global.self = global.self || {};
const { parseJson } = require('../web/core/agent/llm');
const { codeChecks, MODES, newState } = require('../web/core/agent/echo');
let n = 0; const t = (name, f) => { f(); n++; };

t('json in fences', () => assert.deepStrictEqual(parseJson('Voici :\n```json\n{"action":"fini"}\n```'), { action: 'fini' }));
t('json with prose after', () => assert.strictEqual(parseJson('{"ok":true} et voilà').ok, true));
t('json nested', () => assert.deepStrictEqual(parseJson('x {"etapes":["a","b"],"role":"prof"} y').etapes, ['a', 'b']));
t('no json', () => assert.strictEqual(parseJson('rien'), null));

t('empty notebook fails', () => assert.ok(codeChecks(newState('q', 'basic'), MODES.basic).length >= 1));
t('searched but read nothing', () => {
  const st = newState('q', 'basic'); st.notebook.push({ kind: 'recherche', text: 'x' }, { kind: 'note', text: 'y' });
  assert.ok(codeChecks(st, MODES.basic).some((x) => /page lue/.test(x)));
});
t('basic ok with one read source', () => {
  const st = newState('q', 'basic'); st.sources.push({ url: 'https://a.fr/x', read: true });
  st.notebook.push({ kind: 'recherche', text: 'x' }, { kind: 'lecture', text: 'a' }, { kind: 'note', text: 'y' });
  assert.deepStrictEqual(codeChecks(st, MODES.basic), []);
});
t('ultra needs two domains', () => {
  const st = newState('q', 'ultra'); st.sources.push({ url: 'https://a.fr/x', read: true }, { url: 'https://www.a.fr/y', read: true });
  st.notebook.push({ kind: 'recherche', text: 'x' }, { kind: 'lecture', text: 'a' }, { kind: 'note', text: 'y' });
  assert.ok(codeChecks(st, MODES.ultra).some((x) => /2 sources/.test(x)));
  st.sources.push({ url: 'https://b.org/z', read: true });
  assert.deepStrictEqual(codeChecks(st, MODES.ultra), []);
});
t('no search, notes only: ok (no web needed)', () => {
  const st = newState('q', 'basic'); st.notebook.push({ kind: 'note', text: 'calcul fait' });
  assert.deepStrictEqual(codeChecks(st, MODES.basic), []);
});
console.log(`echo-test: all ${n} passed`);
