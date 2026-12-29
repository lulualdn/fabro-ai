// The incremental writer shows the same text as a full render, whatever the size of the pieces, and never splits a code block or a table.
const { open, done } = require('./lib/web-ui.js');
(async () => {
  const { page, errors } = await open({}); const r = await page.evaluate(() => {
    const md = (t) => DOMPurify.sanitize(marked.parse(t, { gfm: true })), flat = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.replace(/\s+/g, ' ').trim(); };
    const texts = {
      'texte simple': 'Un paragraphe.\n\nUn **deuxième** avec `code`.\n\n## Titre\n\nFin.', 'bloc de code avec lignes vides': 'Avant\n\n```js\nlet a = 1;\n\n\nlet b = 2;\n```\n\nAprès\n\n~~~\nx\n\ny\n~~~\n\nFin',
      'liste avec suite indentée': '1. un\n\n   suite de un\n\n2. deux\n\n   ```sh\n   ls\n\n   pwd\n   ```\n\nFin', 'tableau': 'Voici :\n\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n\nEt voilà', 'citation et retours Windows': '> cité\n> encore\n\nBla\r\n\r\nBlo\n\n- a\n- b\n\n\n\nfin', 'bloc jamais fermé': 'Texte\n\n```py\nprint(1)\n\nprint(2)',
    }; const out = [];
    for (const [n, t] of Object.entries(texts)) for (const step of [1, 7, 40]) {
      const box = document.createElement('div'); window.FabroStream.stop(); let okAll = true; for (let i = step; i < t.length + step; i += step) { window.FabroStream.draw(box, t.slice(0, i), md); if (flat(box.innerHTML) !== flat(md(t.slice(0, i)))) okAll = false; }
      out.push([`${n}, par ${step}`, okAll && box.querySelectorAll('pre').length === (md(t).match(/<pre/g) || []).length && box.querySelectorAll('table').length === (md(t).match(/<table/g) || []).length]);
    } return out;
  });
  let bad = 0; for (const [n, c] of r) { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n); } if (errors.length) { bad++; console.log('FAIL erreurs', errors); } await done(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
