// Reads a file shipped next to a module: by URL in the worker (web/ is served by Tauri), from disk in Node tests.
const path = require('path');
function text(dir, rel) {
  if (/^[a-z]+:\/\//i.test(dir)) {
    const x = new XMLHttpRequest(); x.open('GET', new URL(rel, dir + '/').href, false); x.send();
    if (x.status !== 200 && !(x.status === 0 && x.responseText)) throw new Error('missing ' + rel);
    return x.responseText;
  }
  return require('fs').readFileSync(path.join(dir, rel), 'utf8');
}
module.exports = { text };
