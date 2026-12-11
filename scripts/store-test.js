// Ported storage (web/core/store) under plain Node (node:sqlite): same API as 0.2's db.js + store.js.
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fabro-store-'));
process.env.FABRO_DATA = dir;
const db = require('../web/core/store/db');
const st = require('../web/core/store/settings');
db.saveConversation({ id: 'a', title: 'Élève', messages: [{ role: 'user', content: 'bonjour' }] });
assert.strictEqual(db.searchConversations('eleve')[0].id, 'a');
assert.strictEqual(db.listConversations().length, 1);
const id = db.addMemory('aime le thé', 'user');
assert.ok(db.listMemories().find((m) => m.id === id));
st.setSettings({ language: 'fr', engine: { ctx: 4096 } });
st.reset();
const s = st.getSettings();
assert.strictEqual(s.language, 'fr'); assert.strictEqual(s.engine.ctx, 4096); assert.strictEqual(s.engine.gpuLayers, -1);
assert.ok(fs.existsSync(path.join(dir, 'fabro3.sqlite')) && fs.existsSync(path.join(dir, 'machine3.sqlite')));
fs.rmSync(dir, { recursive: true, force: true });
console.log('store-test: ok');
