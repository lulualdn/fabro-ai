// 0.2's store.js API on the 0.3 SQLite storage (settings in store/settings.js, conversations in store/db.js).
const settings = require('./store/settings');
const db = require('./store/db');
module.exports = {
  ...settings,
  listConversations: () => db.listConversations(),
  getConversation: (id) => db.getConversation(id),
  saveConversation: (c) => db.saveConversation(c),
  patchConversation: (id, p) => db.patchConversation(id, p),
  deleteConversation: (id) => db.deleteConversation(id),
};
// Small JSON files that stay files (models/index.json…): written atomically, one write at a time per file.
const fs = require('fs');
const chains = new Map();
module.exports.writeJSON = (file, data) => {
  const prev = chains.get(file) || Promise.resolve();
  const next = prev.then(async () => {
    await fs.promises.mkdir(require('path').dirname(file), { recursive: true });
    const tmp = `${file}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify(data, null, 2));
    await fs.promises.rename(tmp, file);
  });
  chains.set(file, next.catch(() => {}));
  return next;
};
