// Fabro — artefacts MyCahier. Le modèle écrit du Markdown simple dans une balise
//   <artefact type="doc|slides|tableau|page" titre="…"> … </artefact>
// et Fabro en fait une page autonome au style Cahier (mycahier.eu) : CahierDoc, CahierSlide, CahierTab, ou une page
// HTML libre. Un petit modèle n'a donc jamais à écrire de HTML. Chaque page garde sa source (modifiable, exportable).
const TYPES = { doc: 'cahierdoc', document: 'cahierdoc', slides: 'cahierslide', presentation: 'cahierslide', 'présentation': 'cahierslide', tableau: 'cahiertab', table: 'cahiertab', page: 'html', app: 'html', html: 'html' };
const LABEL = { cahierdoc: 'Document', cahierslide: 'Présentation', cahiertab: 'Tableau', html: 'Page' };

// Instruction added to the system prompt (Chat) and to the Rédacteur (Agent).
const PROMPT = `Quand l'utilisateur demande un document, un rapport, une fiche, une présentation, un tableau, une page ou une petite app, mets-le dans une balise artefact :
<artefact type="doc" titre="Titre court">
# Titre
Contenu en Markdown…
</artefact>
Types : doc (document en Markdown), slides (présentation en Markdown, une diapo par titre « ## », séparées par ---), tableau (un tableau Markdown | a | b |, une ligne par entrée), page (HTML complet, seulement pour une page ou une app interactive).
Écris une phrase courte avant la balise, rien après. Une seule balise par réponse. Pas de balise pour une simple réponse.`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Pulls <artefact …>…</artefact> out of a reply. Unclosed at the end (cut by the token limit) counts too.
function extract(text) {
  const out = [];
  const re = /<artefact\b([^>]*)>([\s\S]*?)(?:<\/artefact>|$)/gi;
  const rest = String(text || '').replace(re, (m, attrs, body) => {
    const a = (k) => (new RegExp(k + '\\s*=\\s*"([^"]*)"', 'i').exec(attrs) || [])[1] || '';
    const kind = TYPES[a('type').toLowerCase()] || (/^\s*<(!doctype|html)/i.test(body) ? 'html' : 'cahierdoc');
    let b = body.replace(/^\s*```[a-z]*\n?/i, '').replace(/\n?```\s*$/, '').trim();
    if (!b) return '';
    out.push({ kind, title: (a('titre') || a('title') || firstTitle(b) || LABEL[kind]).slice(0, 120), body: b });
    return `\n[[artefact:${out.length - 1}]]\n`;
  });
  return { text: rest.trim(), arts: out };
}
const firstTitle = (md) => ((/^#{1,2}\s+(.+)$/m.exec(md) || [])[1] || '').trim();

// ─────────────── tiny Markdown → HTML (also shipped inside each page, so it can re-render after an edit) ───────────────
const MD = `function md(s){var e=function(t){return t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')};
var il=function(t){return e(t).replace(/\`([^\`]+)\`/g,'<code>$1</code>').replace(/\\*\\*([^*]+)\\*\\*/g,'<b>$1</b>').replace(/(^|[^*])\\*([^*\\s][^*]*)\\*/g,'$1<i>$2</i>').replace(/\\[([^\\]]+)\\]\\((https?:[^)\\s]+)\\)/g,'<a href="$2" target="_blank" rel="noopener">$1</a>').replace(/\\[(\\d+)\\]/g,'<sup>[$1]</sup>')};
var L=String(s).replace(/\\r/g,'').split('\\n'),o=[],i=0;
while(i<L.length){var l=L[i];
 if(/^\`\`\`/.test(l)){var c=[];i++;while(i<L.length&&!/^\`\`\`/.test(L[i]))c.push(L[i++]);i++;o.push('<pre><code>'+e(c.join('\\n'))+'</code></pre>');continue}
 var h=/^(#{1,4})\\s+(.*)$/.exec(l);if(h){o.push('<h'+h[1].length+'>'+il(h[2])+'</h'+h[1].length+'>');i++;continue}
 if(/^\\s*\\|/.test(l)){var r=[];while(i<L.length&&/^\\s*\\|/.test(L[i]))r.push(L[i++]);o.push(tbl(r,il));continue}
 if(/^\\s*([-*+]|\\d+[.)])\\s+/.test(l)){var ol=/^\\s*\\d/.test(l),it=[];while(i<L.length&&/^\\s*([-*+]|\\d+[.)])\\s+/.test(L[i]))it.push('<li>'+il(L[i++].replace(/^\\s*([-*+]|\\d+[.)])\\s+/,''))+'</li>');o.push((ol?'<ol>':'<ul>')+it.join('')+(ol?'</ol>':'</ul>'));continue}
 if(/^>\\s?/.test(l)){var q=[];while(i<L.length&&/^>\\s?/.test(L[i]))q.push(il(L[i++].replace(/^>\\s?/,'')));o.push('<blockquote>'+q.join('<br>')+'</blockquote>');continue}
 if(/^\\s*(---|\\*\\*\\*)\\s*$/.test(l)){o.push('<hr>');i++;continue}
 if(!l.trim()){i++;continue}
 var p=[];while(i<L.length&&L[i].trim()&&!/^(#{1,4}\\s|\\s*\\||\`\`\`|\\s*([-*+]|\\d+[.)])\\s|>)/.test(L[i]))p.push(il(L[i++]));o.push('<p>'+p.join('<br>')+'</p>')}
return o.join('\\n')}
function rows(r){return r.filter(function(x){return!/^\\s*\\|?\\s*:?-{2,}/.test(x)}).map(function(x){return x.trim().replace(/^\\||\\|$/g,'').split('|').map(function(c){return c.trim()})})}
function tbl(r,il){var R=rows(r);if(!R.length)return'';return'<table><thead><tr>'+R[0].map(function(c){return'<th>'+il(c)+'</th>'}).join('')+'</tr></thead><tbody>'+R.slice(1).map(function(x){return'<tr>'+x.map(function(c){return'<td>'+il(c)+'</td>'}).join('')+'</tr>'}).join('')+'</tbody></table>'}`;

const CSS = `@import url('https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap');
:root{--blue:#3b82f6;--blue-d:#2563eb;--bg:#dce8fb;--surf:#fff;--surf2:#f4f8ff;--surf3:#e8f0fe;--brd:rgba(59,120,220,.11);--brd2:rgba(59,120,220,.22);--tx:#0c1630;--tx2:#374155;--tx3:#8b9cc0;--sh:0 2px 10px rgba(10,30,80,.07);--sh-md:0 6px 24px rgba(10,30,80,.11)}
*{box-sizing:border-box}html,body{margin:0}body{font-family:Nunito,system-ui,sans-serif;background:var(--bg);color:var(--tx);line-height:1.55}
h1,h2,h3,h4{font-family:'Space Grotesk',Nunito,sans-serif;line-height:1.2;margin:1.2em 0 .45em}h1{font-size:1.9rem;margin-top:.2em}h2{font-size:1.35rem}h3{font-size:1.1rem}
a{color:var(--blue-d)}code{background:var(--surf3);padding:1px 5px;border-radius:6px;font-size:.9em}pre{background:var(--surf2);border:1px solid var(--brd);border-radius:12px;padding:12px;overflow:auto}pre code{background:none;padding:0}
blockquote{margin:1em 0;padding:8px 14px;border-left:4px solid var(--blue);background:var(--surf2);border-radius:0 10px 10px 0;color:var(--tx2)}
table{border-collapse:collapse;width:100%;margin:1em 0;background:var(--surf);border-radius:12px;overflow:hidden;box-shadow:var(--sh)}th,td{padding:8px 12px;border-bottom:1px solid var(--brd);text-align:left;vertical-align:top}th{background:var(--surf3);font-weight:800;font-size:.9rem}
sup{color:var(--blue-d);font-weight:700}hr{border:0;border-top:1px solid var(--brd2);margin:1.5em 0}
.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:10px;height:52px;margin:10px;padding:0 14px;background:var(--blue);color:#fff;border-radius:16px;box-shadow:0 4px 18px rgba(59,130,246,.32)}
.top b{font-family:'Space Grotesk',sans-serif;font-size:1rem;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.top small{opacity:.8;font-weight:700;font-size:.72rem;text-transform:uppercase;letter-spacing:.04em}
.top button{border:0;background:rgba(255,255,255,.18);color:#fff;font:800 .8rem Nunito,sans-serif;padding:7px 11px;border-radius:10px;cursor:pointer}.top button:hover{background:rgba(255,255,255,.3)}
@media print{.top{display:none}body{background:#fff}.sheet{box-shadow:none;margin:0}}`;

const TOP = (kind, title, extra = '') => `<div class="top"><small>${LABEL[kind]}</small><b>${esc(title)}</b>${extra}<button onclick="dl()">Télécharger</button><button onclick="print()">Imprimer / PDF</button></div>`;
const DL = (kind) => `function dl(){var data=JSON.stringify({_version:1,_type:'${kind}',title:document.title,content:SRC,settings:{}});var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));a.download=document.title.replace(/[\\\\/:*?"<>|]+/g,'-')+'.${kind}';a.click()}`;
const page = (title, css, body, js) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}${css}</style></head><body>${body}<script>${js}<\/script></body></html>`;
const src = (b) => `var SRC=${JSON.stringify(b).replace(/</g, '\\u003c')};`;

function doc(title, md) {
  return page(title, `.sheet{max-width:820px;margin:8px auto 40px;background:var(--surf);border-radius:18px;box-shadow:var(--sh-md);padding:36px 48px}.sheet:focus{outline:2px solid var(--brd2)}@media(max-width:700px){.sheet{padding:22px}}`,
    TOP('cahierdoc', title, '<button onclick="edit()" id="eb">Modifier</button>') + '<article class="sheet" id="d"></article>',
    `${src(md)}${MD}${DL('cahierdoc')}var d=document.getElementById('d');d.innerHTML=md(SRC);
function edit(){var b=document.getElementById('eb');if(d.isContentEditable){d.contentEditable=false;b.textContent='Modifier';SRC=d.innerText;}else{d.contentEditable=true;d.focus();b.textContent='Terminer';}}`);
}

function slides(title, md) {
  let parts = String(md).split(/\n\s*---\s*\n/);
  if (parts.length < 2) parts = String(md).split(/\n(?=##\s)/);
  const n = parts.filter((p) => p.trim()).length;
  return page(title, `body{height:100vh;overflow:hidden;display:flex;flex-direction:column}.stage{flex:1;display:grid;place-items:center;padding:0 16px 16px}
.slide{width:min(100%,calc((100vh - 110px)*16/9));aspect-ratio:16/9;background:var(--surf);border-radius:20px;box-shadow:var(--sh-md);padding:5% 7%;overflow:auto;display:none;font-size:clamp(14px,1.9vw,26px)}
.slide.on{display:block;animation:in .25s ease}.slide h1{font-size:2.2em;color:var(--blue-d)}.slide h2{font-size:1.6em;color:var(--blue-d);margin-top:0}.slide li{margin:.3em 0}
.slide.cover{display:none;flex-direction:column;justify-content:center}.slide.cover.on{display:flex}
.nav{font-weight:800;font-size:.8rem;min-width:52px;text-align:center}@keyframes in{from{opacity:0;transform:translateY(6px)}}@media(prefers-reduced-motion:reduce){.slide.on{animation:none}}
@media print{body{height:auto;overflow:visible}.slide{display:block!important;page-break-after:always;box-shadow:none;width:100%}}`,
    TOP('cahierslide', title, `<button onclick="go(-1)">‹</button><span class="nav" id="nv"></span><button onclick="go(1)">›</button><button onclick="fs()">Plein écran</button>`) + '<div class="stage" id="st"></div>',
    `${src(md)}${MD}${DL('cahierslide')}var P=SRC.split(/\\n\\s*---\\s*\\n/);if(P.length<2)P=SRC.split(/\\n(?=##\\s)/);P=P.filter(function(p){return p.trim()});
var st=document.getElementById('st');st.innerHTML=P.map(function(p,i){return'<section class="slide'+(i===0&&/^#\\s/.test(p.trim())?' cover':'')+'">'+md(p)+'</section>'}).join('');
var S=[].slice.call(st.children),k=0;function show(){S.forEach(function(s,i){s.classList.toggle('on',i===k)});document.getElementById('nv').textContent=(k+1)+' / '+S.length}
function go(d){k=Math.max(0,Math.min(S.length-1,k+d));show()}function fs(){document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()}
addEventListener('keydown',function(e){if(['ArrowRight','PageDown',' '].indexOf(e.key)>=0){go(1);e.preventDefault()}if(['ArrowLeft','PageUp'].indexOf(e.key)>=0)go(-1);if(e.key==='Home'){k=0;show()}if(e.key==='End'){k=S.length-1;show()}});
st.addEventListener('click',function(e){if(!e.target.closest('a'))go(e.clientX>innerWidth/3?1:-1)});show();/* ${n} */`);
}

function table(title, md) {
  return page(title, `.wrap{max-width:1100px;margin:8px auto 40px;padding:0 10px}.bar{display:flex;gap:8px;align-items:center;margin:0 0 10px}.bar input{flex:1;max-width:320px;border:1px solid var(--brd2);border-radius:10px;padding:8px 12px;font:inherit;background:var(--surf)}
th{cursor:pointer;user-select:none;white-space:nowrap}th:after{content:'';margin-left:4px;opacity:.5}th.asc:after{content:'▲'}th.desc:after{content:'▼'}td[contenteditable]:focus{outline:2px solid var(--blue);background:var(--surf2)}
tfoot td{font-weight:800;background:var(--surf3)}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}.meta{color:var(--tx3);font-size:.8rem;font-weight:700}`,
    TOP('cahiertab', title, '<button onclick="csv()">CSV</button>') + '<div class="wrap"><div class="bar"><input id="q" placeholder="Filtrer…"><span class="meta" id="ct"></span></div><div id="t"></div></div>',
    `${src(md)}${MD}${DL('cahiertab')}var R=rows(SRC.split('\\n').filter(function(l){return/^\\s*\\|/.test(l)}));if(!R.length)R=SRC.trim().split('\\n').map(function(l){return l.split(/;|\\t|,(?=\\S)/).map(function(c){return c.trim()})});
var H=R[0],B=R.slice(1),sort=-1,dir=1;var num=function(v){var x=String(v).replace(/\\s|€|%|\\u00a0/g,'').replace(',','.');return x!==''&&!isNaN(+x)?+x:null};
var isN=H.map(function(_,j){return B.length&&B.every(function(r){return r[j]==null||r[j]===''||num(r[j])!==null})});
function draw(){var q=document.getElementById('q').value.toLowerCase();var L=B.filter(function(r){return!q||r.join(' ').toLowerCase().indexOf(q)>=0});
if(sort>=0)L=L.slice().sort(function(a,b){var x=isN[sort]?num(a[sort]):String(a[sort]),y=isN[sort]?num(b[sort]):String(b[sort]);return(x>y?1:x<y?-1:0)*dir});
var tot=H.map(function(_,j){return isN[j]?L.reduce(function(s,r){return s+(num(r[j])||0)},0):null});
document.getElementById('t').innerHTML='<table><thead><tr>'+H.map(function(h,j){return'<th data-j="'+j+'" class="'+(isN[j]?'n ':'')+(sort===j?(dir>0?'asc':'desc'):'')+'">'+h.replace(/</g,'&lt;')+'</th>'}).join('')+'</tr></thead><tbody>'+L.map(function(r){var i=B.indexOf(r);return'<tr>'+H.map(function(_,j){return'<td contenteditable data-i="'+i+'" data-j="'+j+'"'+(isN[j]?' class="n"':'')+'>'+String(r[j]==null?'':r[j]).replace(/</g,'&lt;')+'</td>'}).join('')+'</tr>'}).join('')+'</tbody>'+(tot.some(function(t){return t!==null})&&L.length>1?'<tfoot><tr>'+tot.map(function(t,j){return t===null?'<td>'+(j===0?'Total':'')+'</td>':'<td class="n">'+(Math.round(t*100)/100).toLocaleString('fr-FR')+'</td>'}).join('')+'</tr></tfoot>':'')+'</table>';
document.getElementById('ct').textContent=L.length+' ligne'+(L.length>1?'s':'')}
document.addEventListener('click',function(e){var th=e.target.closest('th');if(!th)return;var j=+th.dataset.j;if(sort===j)dir=-dir;else{sort=j;dir=1}draw()});
document.addEventListener('input',function(e){var td=e.target.closest('td[data-i]');if(td){B[+td.dataset.i][+td.dataset.j]=td.textContent;SRC='| '+H.join(' | ')+' |\\n|'+H.map(function(){return'---'}).join('|')+'|\\n'+B.map(function(r){return'| '+r.join(' | ')+' |'}).join('\\n')}else if(e.target.id==='q')draw()});
document.addEventListener('focusout',function(e){if(e.target.closest('td[data-i]'))draw()});
function csv(){var c=[H].concat(B).map(function(r){return r.map(function(v){v=String(v==null?'':v);return/[;"\\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}).join(';')}).join('\\n');var a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\\ufeff'+c],{type:'text/csv'}));a.download=document.title+'.csv';a.click()}draw();`);
}

function html(title, body) {
  if (/<html[\s>]/i.test(body)) return /<title>/i.test(body) ? body : body.replace(/<head[^>]*>/i, (m) => `${m}<title>${esc(title)}</title>`);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head><body>${body}</body></html>`;
}

function build(kind, title, body) {
  if (kind === 'cahierslide') return slides(title, body);
  if (kind === 'cahiertab') return table(title, body);
  if (kind === 'html') return html(title, body);
  return doc(title, body);
}

// Turns the artifacts of a reply into saved artifacts; the reply keeps a marker [[artefact:<id>]].
function save(text, { conv, db, uid }) {
  const { text: rest, arts } = extract(text);
  if (!arts.length) return { text, ids: [] };
  const ids = arts.map((a) => {
    const id = uid();
    db.saveArtifact({ id, type: a.kind === 'html' ? 'html' : a.kind, title: a.title, conv: conv && conv.id, versions: [{ content: build(a.kind, a.title, a.body), source: a.body, at: Date.now() }] });
    return { id, kind: a.kind, title: a.title };
  });
  return { text: rest.replace(/\[\[artefact:(\d+)\]\]/g, (m, i) => `[[artefact:${ids[+i].id}]]`), ids };
}

module.exports = { PROMPT, extract, build, save, LABEL, _md: MD };
