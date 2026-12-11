// MyCahier artifacts + connector parsers (node scripts/cahier-test.js).
const assert = require('assert');
const c = require('../web/core/cahier');
let n = 0; const t = (name, f) => { f(); n++; console.log('ok', name); };
t('extract closed', () => { const r = c.extract('Voici.\n<artefact type="slides" titre="Cours">\n# A\n---\n## B\n</artefact>'); assert.equal(r.arts.length, 1); assert.equal(r.arts[0].kind, 'cahierslide'); assert.equal(r.arts[0].title, 'Cours'); assert.match(r.text, /\[\[artefact:0\]\]/); });
t('extract unclosed', () => { const r = c.extract('<artefact type="tableau">\n| a | b |\n|---|---|\n| 1 | 2 |'); assert.equal(r.arts[0].kind, 'cahiertab'); assert.equal(r.arts[0].title, 'Tableau'); });
t('extract fenced + title from md', () => { const r = c.extract('<artefact type="doc">\n```markdown\n# Volcans\ntexte\n```\n</artefact>'); assert.equal(r.arts[0].title, 'Volcans'); assert.ok(!/```/.test(r.arts[0].body)); });
t('no artifact', () => { const r = c.extract('Bonjour'); assert.equal(r.arts.length, 0); assert.equal(r.text, 'Bonjour'); });
t('html page keeps doc', () => { const h = c.build('html', 'X', '<!doctype html><html><head></head><body>hi</body></html>'); assert.match(h, /<title>X<\/title>/); });
t('save', () => { const saved = []; const db = { saveArtifact: (a) => saved.push(a) }; let i = 0; const r = c.save('a <artefact type="doc" titre="T">\n# T\nx\n</artefact>', { conv: { id: 'c1' }, db, uid: () => 'id' + (++i) });
  assert.equal(saved.length, 1); assert.equal(saved[0].type, 'cahierdoc'); assert.match(saved[0].versions[0].content, /<!doctype html>/); assert.match(r.text, /\[\[artefact:id1\]\]/); });
t('escape title', () => { assert.ok(!/<script>alert/.test(c.build('cahierdoc', '<script>alert(1)</script>', 'x').split('<script>var SRC')[0])); });
// connectors: pure parsers
global.self = { ipc: { handle() {} } };
const cn = require('../web/core/connectors');
t('ics', () => { const d = new Date(Date.now() + 2 * 864e5); const p = (x) => String(x).padStart(2, '0');
  const ics = `BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T090000Z\nSUMMARY:Réunion\\, équipe\nLOCATION:Lyon\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART:20000101\nSUMMARY:Vieux\nEND:VEVENT\nEND:VCALENDAR`;
  const l = cn.icsEvents(ics, 7); assert.equal(l.length, 1); assert.equal(l[0].titre, 'Réunion, équipe'); assert.equal(l[0].lieu, 'Lyon'); });
t('rss + atom', () => { const l = cn.feedItems('<rss><channel><item><title><![CDATA[Titre & co]]></title><link>https://a.fr/1</link><description>&lt;p&gt;Résumé&lt;/p&gt;</description></item></channel></rss>');
  assert.equal(l[0].titre, 'Titre & co'); assert.equal(l[0].lien, 'https://a.fr/1');
  const a = cn.feedItems('<feed><entry><title>X</title><link href="https://b.fr/2"/><updated>2026</updated></entry></feed>'); assert.equal(a[0].lien, 'https://b.fr/2'); });
console.log(`${n} passed`);
