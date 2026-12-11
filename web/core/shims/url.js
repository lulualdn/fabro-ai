const toPath = (u) => decodeURIComponent(new URL(u).pathname).replace(/^\/([a-zA-Z]:)/, '$1');
module.exports = { URL, URLSearchParams, fileURLToPath: toPath, pathToFileURL: (p) => new URL('file://' + (p.startsWith('/') ? '' : '/') + p.replace(/\\/g, '/')) };
