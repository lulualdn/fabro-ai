// Checks every shim against the real Rust host. Run with FABRO_SELFTEST=1 (prints the report and quits).
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { spawn } = require('child_process');
const { app } = require('electron');

self.ipc.handle('selftest:run', async () => {
  const res = [];
  const ok = (name, cond, extra) => res.push({ name, ok: !!cond, extra });
  const t = async (name, f) => { try { await f(); } catch (e) { ok(name, false, String(e.message || e)); } };
  const dir = path.join(app.getPath('userData'), 'selftest');
  await t('fs sync', () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'a.txt'), 'héllo');
    ok('fs sync', fs.readFileSync(path.join(dir, 'a.txt'), 'utf8') === 'héllo' && fs.existsSync(dir) && fs.readdirSync(dir).includes('a.txt'));
  });
  await t('fs binary', async () => {
    await fs.promises.writeFile(path.join(dir, 'b.bin'), Buffer.from([0, 1, 255]));
    const b = await fs.promises.readFile(path.join(dir, 'b.bin'));
    ok('fs binary', b.length === 3 && b[2] === 255);
  });
  await t('fs scope', () => { let denied = false; try { fs.readFileSync(os.platform() === 'win32' ? 'C:\\Windows\\win.ini' : '/etc/hostname', 'utf8'); } catch (e) { denied = e.code === 'EACCES'; } ok('fs scope', denied); });
  await t('sqlite', () => {
    const db = new DatabaseSync(path.join(dir, 't.sqlite'));
    db.exec("DROP TABLE IF EXISTS x; CREATE TABLE x (id INTEGER PRIMARY KEY, s TEXT, b BLOB); CREATE VIRTUAL TABLE IF NOT EXISTS f USING fts5(body)");
    db.prepare('INSERT INTO x (s, b) VALUES (?, ?)').run('un', new Uint8Array(new Float32Array([1.5]).buffer));
    const r = db.prepare('SELECT * FROM x WHERE s = :s').get({ s: 'un' });
    const v = db.prepare('SELECT vec_version() v').get();
    ok('sqlite', r && new Float32Array(r.b.buffer)[0] === 1.5 && /^v/.test(v.v), v.v);
  });
  await t('spawn', () => new Promise((resolve) => {
    const cp = os.platform() === 'win32' ? spawn('cmd', ['/c', 'echo', 'pong']) : spawn('sh', ['-c', 'read x; echo "p$x"']);
    let out = ''; cp.stdout.on('data', (d) => { out += d; });
    if (os.platform() !== 'win32') cp.stdin.end('ong\n');
    cp.on('close', (code) => { ok('spawn', /pong/.test(out) && code === 0, out.trim()); resolve(); });
    cp.on('error', (e) => { ok('spawn', false, e.message); resolve(); });
  }));
  await t('crypto', () => ok('crypto', crypto.createHash('sha256').update('abc').digest('hex') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'));
  await t('sha256 file', async () => {
    const p = path.join(dir, 'h.txt'); fs.writeFileSync(p, 'abc');
    ok('sha256 file', (await self.host.call('fs.sha256', { path: p })) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  await t('harness', async () => {
    const inv = (ch, ...a) => self.ipc.call(ch, ...a);
    await inv('ext:import', 'skills', { name: 'SKILL.md', text: '---\nname: Rapport sourcé\ndescription: Structure un rapport avec des sources\n---\nToujours finir par une liste de sources.' });
    const sk = require('./harness').skillsFor('fais un rapport sourcé sur le vélo');
    await inv('ext:import', 'themes', { name: 'nord.json', text: JSON.stringify({ name: 'Nord', colors: { bg: '#eceff4', panel: '#d8dee9', accent: '#5e81ac' } }) });
    const th = await inv('themes:list');
    const task = await inv('tasks:save', { name: 'Test', prompt: 'x', mode: 'chat', every: 'day', at: '07:30' });
    let stage = 'start'; try {
    const st = await inv('api:start'); stage = 'key'; const key = await inv('api:key'); stage = 'get ' + typeof key + ' ' + String(key).length;
    const r = await self.host.call('http.request', { url: `http://127.0.0.1:${st.port}/v1/models`, headers: { Authorization: 'Bearer ' + key } });
    const bad = await self.host.call('http.request', { url: `http://127.0.0.1:${st.port}/v1/models` });
    await inv('api:stop'); var R = r, B = bad; } catch (e) { throw new Error(stage + ': ' + e.message); }
    const r = R, bad = B;
    const models = JSON.parse(r.body).data.length;
    ok('harness', sk && /Toujours finir/.test(sk.text) && th.some((x) => x.name === 'Nord') && task.nextAt > Date.now() && models >= 3 && bad.status === 401,
      `skill ${!!sk}, thème ${th.length}, tâche ${new Date(task.nextAt).toLocaleString('fr-FR')}, api ${models} modèles, sans clé ${bad.status}`);
  });
  await t('kit convert', () => {
    const page = require('./kitconv/runtime').page('<div class="k-card"><h1>Vieux</h1><i data-icon="star"></i></div>', { legacy: true, type: 'document' });
    ok('kit convert', /<html/i.test(page) && page.length > 2000 && /k-card/.test(page), page.length + ' octets');
  });
  await t('specs', () => { const s = self.host.callSync('sys.specs'); ok('specs', s.ramGB > 0 && s.cpu.threads > 0, `${s.cpu.model}, ${s.ramGB} Go, ${s.accel}`); });
  fs.rmSync(dir, { recursive: true, force: true });
  return res;
});

// Storage ported from 0.2 (db.js + store.js on SQLite).
self.ipc.handle('selftest:store', async () => {
  const res = [];
  const ok = (name, cond, extra) => res.push({ name, ok: !!cond, extra });
  try {
    const db = require('./store/db');
    const st = require('./store/settings');
    db.saveConversation({ id: 'st1', title: 'Test élève', messages: [{ role: 'user', content: 'bonjour le monde' }] });
    const found = db.searchConversations('eleve');
    ok('db conversations + fts', found.some((r) => r.id === 'st1'), found.length);
    db.deleteConversation('st1');
    st.setSettings({ language: 'fr', engine: { ctx: 12288 } });
    st.reset();
    const s = st.getSettings();
    ok('settings (compte + machine)', s.language === 'fr' && s.engine.ctx === 12288 && s.gen.temperature === 0.7);
  } catch (e) { ok('store', false, e.stack || e.message); }
  return res;
});
