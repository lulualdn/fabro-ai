// The account list lives in Rust (src-tauri/src/accounts.rs). What the ported modules need from it.
const path = require('path');
const paths = require('../paths');
let cache = null, at = 0;
const get = () => {
  if (!cache || Date.now() - at > 2000) {
    if (typeof self !== 'undefined' && self.host) { const s = self.host.callSync('acct.status'); cache = { accounts: s.accounts }; }
    else { try { cache = JSON.parse(require('fs').readFileSync(paths.inShared('accounts.json'), 'utf8')); } catch { cache = { accounts: [] }; } }
    at = Date.now();
  }
  return cache;
};
const dirOf = (id) => path.join(paths.sharedDir(), 'accounts', String(id).replace(/[^a-z0-9]/g, ''));
module.exports = { get, dirOf, find: (id) => get().accounts.find((a) => a.id === id) || null };
