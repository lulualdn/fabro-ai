// Attachments: the « + » of the chat bar and drag and drop. The text is extracted here, in the page
// (PDF with pdf.js, Office and OpenDocument by reading their XML), then sent with the message.
(() => {
  const TEXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|html?|css|js|mjs|ts|tsx|jsx|py|rs|go|java|kt|c|h|cpp|hpp|cs|php|rb|swift|sh|bat|ps1|ya?ml|toml|ini|cfg|log|sql|tex|srt|vtt)$/i;
  const OFFICE = /\.(docx|xlsx|pptx|odt|ods|odp)$/i;
  const ACCEPT = '.pdf,.docx,.xlsx,.pptx,.odt,.ods,.odp,.txt,.md,.csv,.tsv,.json,.xml,.html,.htm,.py,.js,.ts,.rs,.go,.java,.c,.cpp,.cs,.php,.rb,.sh,.yaml,.yml,.toml,.sql,.log,.srt';
  const MAX_FILE = 40 << 20;
  const HERE = (document.currentScript && document.currentScript.src) || location.href;

  // ── zip (central directory) + deflate-raw through DecompressionStream ──
  async function unzip(buf, want) {
    const v = new DataView(buf), u8 = new Uint8Array(buf), out = {};
    let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Archive illisible.');
    let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true), dec = new TextDecoder();
    for (let i = 0; i < n; i++) {
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      if (!want(name)) continue;
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), data = u8.subarray(start, start + csize);
      if (method === 0) out[name] = dec.decode(data);
      else if (method === 8) out[name] = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    return out;
  }
  const ent = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
  const strip = (x) => ent(x.replace(/<[^>]+>/g, ''));
  const byNum = (a, b) => (+(a.match(/(\d+)\.xml$/) || [])[1] || 0) - (+(b.match(/(\d+)\.xml$/) || [])[1] || 0);

  async function office(name, buf) {
    const ext = name.split('.').pop().toLowerCase();
    if (ext === 'docx') {
      const f = await unzip(buf, (n) => n === 'word/document.xml');
      return (f['word/document.xml'] || '').replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n').split(/<\/w:p>/).map(strip).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    }
    if (ext === 'pptx') {
      const f = await unzip(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
      return Object.keys(f).sort(byNum).map((k, i) => `## Diapo ${i + 1}\n` + f[k].split(/<\/a:p>/).map(strip).filter((x) => x.trim()).join('\n')).join('\n\n');
    }
    if (ext === 'xlsx') {
      const f = await unzip(buf, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n) || n === 'xl/workbook.xml');
      const shared = (f['xl/sharedStrings.xml'] || '').split(/<\/si>/).map(strip);
      const names = [...(f['xl/workbook.xml'] || '').matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((m) => ent(m[1]));
      return Object.keys(f).filter((k) => /worksheets/.test(k)).sort(byNum).map((k, i) => {
        const rows = [...f[k].matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].slice(0, 2000).map((r) => [...r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
          const t = (c[1].match(/t="(\w+)"/) || [])[1], val = ((c[2] || '').match(/<v>([\s\S]*?)<\/v>/) || [])[1], is = ((c[2] || '').match(/<is>([\s\S]*?)<\/is>/) || [])[1];
          return t === 's' ? shared[+val] || '' : t === 'inlineStr' ? strip(is || '') : ent(val || '');
        }).join('\t'));
        return `## Feuille ${names[i] || i + 1}\n` + rows.join('\n');
      }).join('\n\n');
    }
    // OpenDocument
    const f = await unzip(buf, (n) => n === 'content.xml');
    const x = f['content.xml'] || '';
    if (ext === 'ods') return x.split(/<\/table:table-row>/).map((r) => r.split(/<\/table:table-cell>/).map(strip).join('\t').replace(/\t+$/, '')).filter(Boolean).join('\n');
    return x.replace(/<text:tab\/>/g, '\t').replace(/<text:line-break\/>/g, '\n').split(/<\/text:(?:p|h)>/).map(strip).filter((l) => l.trim()).join('\n');
  }

  let pdfjs = null;
  async function pdf(buf) {
    if (!pdfjs) { pdfjs = await import('./vendor/pdfjs/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', HERE).href; }
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
    const out = [];
    for (let i = 1; i <= Math.min(doc.numPages, 400); i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      let line = '', y = null; const lines = [];
      for (const it of tc.items) { const yy = Math.round(it.transform[5]); if (y !== null && Math.abs(yy - y) > 2) { lines.push(line); line = ''; } line += it.str; y = yy; if (it.hasEOL) { lines.push(line); line = ''; y = null; } }
      if (line) lines.push(line);
      out.push(`## Page ${i}\n` + lines.map((l) => l.trim()).filter(Boolean).join('\n'));
    }
    await doc.destroy();
    const t = out.join('\n\n');
    if (t.replace(/## Page \d+/g, '').trim().length < 20) throw new Error('Ce PDF ne contient que des images (scan) : pas de texte à lire.');
    return t;
  }

  async function read(file) {
    if (file.size > MAX_FILE) throw new Error(`${file.name} : trop gros (40 Mo au plus).`);
    const n = file.name;
    if (/\.pdf$/i.test(n)) return { name: n, kind: 'pdf', text: await pdf(await file.arrayBuffer()) };
    if (OFFICE.test(n)) return { name: n, kind: n.split('.').pop().toLowerCase(), text: await office(n, await file.arrayBuffer()) };
    if (TEXT.test(n) || /^text\//.test(file.type)) return { name: n, kind: 'texte', text: await file.text() };
    if (/^image\//.test(file.type)) throw new Error(`${n} : les images ne sont pas encore lues par les modèles Fabro.`);
    throw new Error(`${n} : format pas encore pris en charge.`);
  }

  const pick = () => new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = ACCEPT; i.style.display = 'none';
    i.onchange = () => { res([...i.files]); i.remove(); };
    document.body.appendChild(i); i.click();
  });

  window.FabroAttach = { read, pick, ACCEPT };
})();
