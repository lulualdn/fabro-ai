const { app, BrowserWindow, ipcMain, shell, nativeTheme, Menu, dialog } = require('electron');
// Fabro Anywhere full interface: must see every ipcMain.handle() registration, so it goes first.
const path = require('path');
const store = require('./store');
const system = require('./system');
const engine = require('./engine');
const models = require('./models');
const chat = require('./chat');
const updater = require('./updater');
const providers = require('./providers');
const desktop = require('./desktop');
const usage = require('./usage');
const monitor = require('./monitor');
const localapi = require('./localapi');
const db = require('./db');
const brain = require('./brain');
const exporter = require('./export');
const agent = require('./agent');
require('./agent/files'); require('./agent/core-tools'); require('./agent/reader'); require('./agent/vision'); require('./agent/diag'); require('./agent/knowledge'); require('./agent/mod-tools'); require('./workshop').registerTool(); require('./maps').registerTools(); require('./agent/shell'); require('./agent/documents'); require('./agent/plan'); require('./agent/layout'); require('./agent/design'); require('./agent/webimages'); require('./agent/extras'); require('./agent/installs'); require('./agent/docmaker'); require('./agent/wakeup'); require('./agent/models'); const filetools = require('./agent/filetools');
const tasks = require('./tasks');
const browser = require('./agent/browser');
const computer = require('./computer');
const skills = require('./agent/skills');
const python = require('./agent/python');
const mcp = require('./agent/mcp');
const searxng = require('./searxng');
const tools = require('./tools');
const code = require('./code');
const rag = require('./rag');
const voice = require('./voice');
const images = require('./images');
const crash = require('./crash');
const runtime = require('./runtime');
const anywhere = require('./anywhere');
const mods = require('./mods');
const accounts = require('./accounts'); // local accounts: picks / migrates the account before anything else starts
const S = () => store.getSettings();
exporter.registerScheme();
// Fabro Anywhere: let phones on the same network reach the computer directly (real local addresses
// instead of obfuscated .local names in WebRTC candidates).
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
// voice mode runs Whisper and Piper in the page (WebAssembly): shared memory lets them use several cores
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');

let win = null;
const agentReqs = new Map(); // desktop requests that used tools → notify paired phones when they finish in the background
const send = (ch, data) => {
  if (win && !win.isDestroyed()) win.webContents.send(ch, data);
  if (ch === 'chat:event') {
    desktop.forward(ch, data);
    if (data.type === 'tool_start' && !data.parent) agentReqs.set(data.reqId, (agentReqs.get(data.reqId) || 0) + 1);
    if ((data.type === 'done' || data.type === 'error') && agentReqs.has(data.reqId)) {
      const n = agentReqs.get(data.reqId); agentReqs.delete(data.reqId);
      if (n >= 2 && data.type === 'done' && win && !win.isDestroyed() && (!win.isVisible() || !win.isFocused())) {
        win.webContents.executeJavaScript('S.conv ? JSON.stringify({ id: S.conv.id, title: S.conv.title }) : null', true)
          .then((j) => { const c = j ? JSON.parse(j) : {}; anywhere.desktopAgentDone({ title: c.title || 'Fabro', convId: c.id }); }).catch(() => {});
      }
    }
  }
};
const isMac = process.platform === 'darwin';

if (!app.requestSingleInstanceLock()) app.quit();

// fabro:// links (from a browser or any app): fabro://new?q=…, fabro://chat/<id>, fabro://settings/<tab>
const PROTOCOL = 'fabro';
if (process.env.FABRO_E2E) { /* tests never register the link handler on the machine */ }
else if (process.defaultApp && process.argv.length >= 2) app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
else app.setAsDefaultProtocolClient(PROTOCOL);
let pendingLink = null, rendererReady = false;
function parseLink(raw) {
  try {
    const u = new URL(raw); if (u.protocol !== PROTOCOL + ':') return null;
    const parts = [u.hostname, ...u.pathname.split('/')].filter(Boolean).map(decodeURIComponent);
    const q = u.searchParams;
    return { action: parts[0] || 'open', id: parts[1] || q.get('id') || '', tab: parts[1] || q.get('tab') || '', q: (q.get('q') || q.get('prompt') || '').slice(0, 20000) };
  } catch { return null; }
}
function openLink(raw) {
  const l = parseLink(raw); if (!l) return;
  if (!rendererReady || !win) { pendingLink = l; return; }
  desktop.showMain();
  win.webContents.send('app:deeplink', l);
}
const linkIn = (argv) => (argv || []).find((a) => typeof a === 'string' && a.startsWith(PROTOCOL + '://'));
app.on('open-url', (e, url) => { e.preventDefault(); openLink(url); }); // macOS
app.on('second-instance', (_e, argv) => { const pk = accounts.pickerWindow(); if (pk) { if (pk.isMinimized()) pk.restore(); pk.focus(); return; } desktop.showMain(); const l = linkIn(argv); if (l) openLink(l); openSkill(skillImport.skillFileIn(argv.slice(1))); });
{ const l = linkIn(process.argv); if (l) pendingLink = parseLink(l); }
// .skill files opened with Fabro (double-click, "open with", drop on the icon): the window shows the import preview.
const skillImport = require('./skillimport'); let pendingSkill = skillImport.skillFileIn(process.argv.slice(1));
const openSkill = (f) => { if (!f) return; if (!rendererReady || !win) { pendingSkill = f; return; } desktop.showMain(); win.webContents.send('skillimport:open', { path: f }); };
app.on('open-file', (e, f) => { e.preventDefault(); openSkill(f); }); // macOS

function overlayColors(dark) {
  if (store.getSettings().devMode) return { color: dark ? '#3a2a12' : '#f6d48a', symbolColor: dark ? '#f6d48a' : '#3a2a12', height: 28 };
  return { color: dark ? '#141312' : '#f6f3ef', symbolColor: dark ? '#b3aba2' : '#5c554e', height: 44 };
}

// The v1 interface (src/renderer/v1) by default; the previous one stays reachable (Settings → Advanced) for what
// isn't rebuilt yet. ui:switch swaps them and reloads the window.
let uiHash = '';
function uiFile() { return path.join(__dirname, '..', 'renderer', ...(store.getSettings().ui === 'legacy' ? ['index.html'] : ['v1', 'index.html'])); }
function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 760, minHeight: 520, show: false,
    title: 'Fabro',
    backgroundColor: dark ? '#141312' : '#f6f3ef',
    titleBarStyle: 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 24, y: 25 } } : { titleBarOverlay: overlayColors(dark) }),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true,
      backgroundThrottling: false, // keeps streaming while hidden in the tray (quick bar answers)
    },
  });
  desktop.attachMain(win);
  win.loadFile(uiFile());
  // Developer mode: F12 / Ctrl+Shift+I devtools, Ctrl+R reload.
  win.webContents.on('before-input-event', (e, input) => {
    if (!store.getSettings().devMode || input.type !== 'keyDown') return;
    const k = input.key.toLowerCase();
    if (k === 'f12' || ((input.control || input.meta) && input.shift && k === 'i')) { win.webContents.toggleDevTools(); e.preventDefault(); }
    if ((input.control || input.meta) && !input.shift && k === 'r') { win.webContents.reload(); e.preventDefault(); }
  });
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  // a crashed window restarts without mods (Settings shows it and can turn them back on)
  win.webContents.on('render-process-gone', (_e, d) => { if (d && d.reason !== 'clean-exit') store.setSettings({ mods: { safe: true } }).catch(() => {}); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  // Microphone for dictation / voice mode (the app's own page only); nothing else.
  win.webContents.session.setPermissionRequestHandler((wc, perm, cb, details) => cb(wc === win.webContents && (perm === 'media' && (!details.mediaTypes || details.mediaTypes.every((t) => t === 'audio')) || perm === 'clipboard-sanitized-write' || (perm === 'geolocation' && require('./maps').geoPermission()))));
  win.webContents.session.setPermissionCheckHandler((wc, perm) => perm === 'media' || perm === 'clipboard-sanitized-write' || (perm === 'geolocation' && require('./maps').geoPermission()));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); shell.openExternal(url); } });
}

function registerIpc() {
  const h = (ch, fn) => ipcMain.handle(ch, (_e, ...a) => fn(...a));

  h('ui:switch', async (to, page) => {
    await store.setSettings({ ui: to === 'legacy' ? 'legacy' : 'v1' }); uiHash = String(page || '');
    if (win && !win.isDestroyed()) win.loadFile(uiFile(), uiHash ? { hash: uiHash } : undefined);
    return true;
  });
  require('./share').register(h);
  require('./agent/knowledge').register(h);
  require('./mcpb').register(h);
  require('./cli-bridge').register(h);
  require('./engines').register(h, (ch, d) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send(ch, d); });
  require('./arena').register(h, (ch, d) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send(ch, d); });
  require('./maps').register(h);
  h('workshop:detect', () => require('./workshop').detect(true)); h('workshop:state', (root) => require('./workshop').state(String(root || '')));
  h('app:info', () => ({
    version: app.getVersion(), platform: process.platform, packaged: app.isPackaged, e2e: !!process.env.FABRO_E2E,
    locale: app.getLocale(), systemLanguages: app.getPreferredSystemLanguages(),
    userName: (() => { try { return require('os').userInfo().username; } catch { return ''; } })(),
    lanIp: (() => { try { return Object.values(require('os').networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address || ''; } catch { return ''; } })(),
  }));
  h('settings:get', () => store.getSettings());
  h('settings:set', (patch) => store.setSettings(patch));
  h('system:specs', () => system.getSpecs());

  h('conv:list', (o) => db.listConversations(o || {}));
  h('conv:get', (id) => db.getConversation(id));
  h('conv:save', (c) => db.saveConversation(anywhere.mergeOnSave(c)));
  h('conv:delete', (id) => { anywhere.tombstone(id); return db.deleteConversation(id); });
  h('conv:patch', (id, patch) => db.patchConversation(id, patch));
  h('conv:search', (text) => db.searchConversations(text));

  h('memory:list', () => db.listMemories());
  h('memory:add', (text) => db.addMemory(text, 'user', 'fact'));
  h('memory:update', (id, text) => db.updateMemory(id, text));
  h('memory:delete', (id) => db.deleteMemory(id));
  h('memory:clear', () => db.clearMemories());
  h('artifacts:list', () => db.listArtifacts());
  h('files:ingest', (o) => filetools.ingest(o || {}));
  h('files:preview', async (p) => {
    const fsx = require('fs'); if (!p || !fsx.existsSync(p)) throw new Error('File not found');
    if (/\.pdf$/i.test(p)) { const r = await require('./agent/layout').renderPdf(fsx.readFileSync(p), { maxPages: 30, width: 900, keep: true }); return { pages: r.pages, images: r.each }; }
    return { text: String(await require('./rag').extract(p).catch(() => '') || '').slice(0, 200000) };
  });
  h('artifacts:get', (id) => db.getArtifact(id));
  h('artifacts:save', async (a) => {
    // an artifact written in chat: real photos and missing icons are fetched once, now (Fabro Kit)
    const last = a && a.versions && a.versions[a.versions.length - 1];
    if (last && last.by === 'ai' && !last.baked && ['html', 'document', 'slides', 'svg'].includes(a.type)) {
      try { const b = await require('./kit').bake(last.content); last.content = b.html; } catch {}
      last.baked = true;
    }
    const saved = db.saveArtifact(a); if (saved && saved.pdf && saved.pdf.file) { try { await require('./agent/layout').buildPdf(db.getArtifact(saved.id), null); } catch (e) { console.error('pdf rebuild', e); } } return saved; });
  h('artifacts:delete', (id) => db.deleteArtifact(id));
  h('artifacts:thumb', (id, v) => require('./kit/thumb').thumb(db.getArtifact(id), v)); // card picture (page 1)
  h('artifacts:check', async (id) => { const a = db.getArtifact(id); if (!a) return null; const r = await require('./kit/qa').check(a.versions[a.versions.length - 1].content, { type: a.type, title: a.title }); return { ok: r.ok, errors: r.errors, warnings: r.warnings, image: r.image }; });
  // Fabro Docs / Slides / Calc: import Office & OpenDocument files, export to them, visual edits
  h('artifacts:import', async (paths) => {
    if (!paths || !paths.length) { const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Documents', extensions: ['docx', 'odt', 'pptx', 'odp', 'xlsx', 'ods', 'csv', 'html', 'htm', 'md', 'txt', 'svg', 'js', 'ts', 'py', 'lua', 'json', 'css'] }, { name: '*', extensions: ['*'] }] }); if (r.canceled) return []; paths = r.filePaths; }
    const office = require('./office'), out = [];
    for (const f of paths) { const a = office.importFile(f); db.saveArtifact(a); out.push({ id: a.id, title: a.title, type: a.type }); }
    return out;
  });
  h('artifacts:exportOffice', async (id, v, fmt) => {
    const a = db.getArtifact(id); if (!a) throw new Error('Artifact not found');
    const names = { docx: 'Word', odt: 'OpenDocument Text', pptx: 'PowerPoint', odp: 'OpenDocument Presentation', xlsx: 'Excel', ods: 'OpenDocument Spreadsheet', csv: 'CSV' };
    const safe = String(a.title || 'Fabro').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Fabro';
    const r = await dialog.showSaveDialog(win, { defaultPath: `${safe}.${fmt}`, filters: [{ name: names[fmt] || fmt, extensions: [fmt] }] });
    if (r.canceled || !r.filePath) return null;
    require('fs').writeFileSync(r.filePath, await require('./office').exportArtifact(a, fmt, v));
    return r.filePath;
  });
  h('artifacts:applyEdits', (id, v, ops) => {
    const a = db.getArtifact(id); if (!a) throw new Error('Artifact not found');
    const base = a.versions[v ?? a.versions.length - 1];
    const r = require('./office/editor').applyOps(base.content, ops || []);
    if (!r.applied) return a;
    a.versions.push({ content: r.html, at: Date.now(), by: 'user' }); // visual edits: the page becomes the source (an imported file's text edits are done by the AI)
    return db.saveArtifact(a);
  });
  h('artifacts:describe', (id, v, ids) => { const a = db.getArtifact(id); if (!a) return []; return require('./office/editor').describe(a.versions[v ?? a.versions.length - 1].content, ids || []); });
  h('artifacts:saveImage', (dataUrl) => { const m = /^data:[^;]+;base64,(.*)$/.exec(dataUrl || ''); if (!m) return null; return require('./kit').saveImg(Buffer.from(m[1], 'base64')); });
  h('export:save', (o) => exporter.save(win, o));
  h('art:preview', (html) => exporter.setPreview(html));
  h('brain:title', (o) => brain.title(o));
  h('brain:memories', (o) => brain.memories(o));
  h('brain:style', (o) => brain.style(o));

  h('models:catalog', () => models.catalog());
  h('models:installed', () => models.installed());
  h('models:search', (q) => models.search(q));
  h('models:files', (repo) => models.repoFiles(repo));
  h('models:download', (o) => models.download(o));
  h('models:cancel', (id) => models.cancel(id));
  h('models:pause', (id) => models.pause(id));
  h('models:resume', (id) => models.resume(id));
  h('models:delete', async (id) => { await engine.stop(id); const r = await models.remove(id); if (r && r.sharedWith) send('accounts:event', { type: 'modelKept', id, sharedWith: r.sharedWith }); return r; });
  h('models:rename', (id, name) => models.rename(id, name));
  h('models:verify', (id) => models.verify(id));
  h('models:move', (id, lib) => models.move(id, lib, () => engine.stop(id)));
  h('models:plans', () => models.plans((m) => engine.optionsFor(m)));
  h('models:libraries', () => models.librariesView());
  h('models:addLibrary', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled || !r.filePaths[0] ? null : models.addLibrary(r.filePaths[0]);
  });
  h('models:removeLibrary', (id) => models.removeLibrary(id));
  h('models:defaultLibrary', (id) => models.setDefaultLibrary(id));
  h('models:scanImports', async (pick) => {
    let folder = null;
    if (pick) { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] }); if (r.canceled || !r.filePaths[0]) return null; folder = r.filePaths[0]; }
    return models.scanImports(folder);
  });
  h('models:import', (list) => models.importModels(list));
  h('models:profile', async (id, patch) => { await store.setSettings({ modelProfiles: { [id]: patch } }); return store.getSettings().modelProfiles[id]; });

  h('engine:status', () => engine.getStatus());
  h('engine:update', () => engine.checkUpdate());
  h('engine:reinstall', () => engine.install());
  h('engine:stop', (id) => engine.stop(id));
  h('engine:load', async (id) => { const m = await models.getLocal(id); if (!m) throw new Error('Model not found'); await engine.ensure(m); return true; });
  h('engine:rollback', () => engine.rollback('manual'));
  h('engine:logs', () => engine.logs());
  h('engine:energy', () => engine.setEnergy());
  h('monitor:sample', () => monitor.sample(engine.getStatus().loaded || []));
  h('usage:summary', (days) => usage.summary(days || 30));
  h('usage:conv', (id) => usage.forConv(id));
  h('usage:clear', () => usage.clear());
  h('localapi:status', () => localapi.getStatus());
  h('localapi:apply', () => localapi.apply());
  h('localapi:models', async () => (await localapi.catalog()).map(({ _ref, ...m }) => m));
  h('engine:diagnostics', async () => ({ app: app.getVersion(), platform: `${process.platform} ${process.arch}`, electron: process.versions.electron, ...(await engine.diagnostics()) }));

  h('providers:view', () => providers.view());
  h('providers:detect', () => providers.detect());
  h('providers:add', (o) => providers.add(o));
  h('providers:update', (id, patch) => providers.update(id, patch));
  h('providers:remove', (id) => providers.remove(id));
  h('providers:refresh', (id) => providers.refresh(id));
  h('providers:enable', (on) => providers.setEnabled(on));
  h('providers:models', () => providers.chatModels());
  h('providers:free', (on) => providers.setFree(on));

  h('chat:send', (payload) => { chat.send(payload, (ev) => send('chat:event', ev)); return true; });
  h('chat:abort', (id) => chat.abort(id));
  h('tasks:list', () => tasks.list());
  h('tasks:create', (o) => tasks.create(o));
  h('tasks:update', (id, patch) => tasks.update(id, patch));
  h('tasks:remove', (id) => tasks.remove(id));
  h('tasks:run', (id) => { tasks.run(id, 'manual').catch(() => {}); return true; });
  h('chat:inject', (id, text) => chat.inject(id, text));
  h('chat:answer', (reqId, callId, value) => chat.answer(reqId, callId, value));

  h('agent:tools', () => agent.list());
  h('agent:policy', async (name, value) => { await agent.setPolicy(name, value); return agent.list(); });
  h('agent:addFolder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const cur = (store.getSettings().agent || {}).folders || [];
    await store.setSettings({ agent: { folders: [...new Set([...cur, r.filePaths[0]])] } });
    return store.getSettings().agent.folders;
  });
  h('agent:removeFolder', async (f) => { await store.setSettings({ agent: { folders: ((store.getSettings().agent || {}).folders || []).filter((x) => x !== f) } }); return store.getSettings().agent.folders; });
  h('browser:bounds', (b) => browser.setBounds(b));
  h('browser:control', (action, arg) => browser.control(action, arg));
  h('browser:state', () => browser.state());
  h('computer:test', () => computer.test());
  h('computer:status', () => computer.status());
  h('deps:status', async () => ({ ...python.deps(), searxng: searxng.status(), git: (await code.deps()).git }));
  h('deps:install', async (dep) => {
    const prog = (p) => send('deps:progress', { dep, p });
    if (dep === 'python') return python.install(prog);
    if (dep === 'searxng') { const r = await searxng.install(prog); await store.setSettings({ search: { searxngDeclined: false } }); searxng.start(S().lang).catch(() => {}); return r; }
    if (dep === 'git') return code.install(prog);
    if (dep === 'images') return images.install(prog);
    if (dep === 'voice') return voice.install(prog);
    throw new Error('Unknown dependency');
  });
  h('search:engines', () => { searxng.setConfig((S().search || {}).searxng || {}); return { list: searxng.engineList(), status: searxng.status() }; });
  h('deps:remove', (dep) => { if (dep === 'searxng') return searxng.remove(); throw new Error('Unknown dependency'); });
  // Tool runtime + crash reports
  h('runtime:status', () => runtime.status());
  h('crash:list', () => crash.list().map(({ stack, ...r }) => r));
  h('crash:folder', () => { require('fs').mkdirSync(crash.dir(), { recursive: true }); shell.openPath(crash.dir()); });
  h('crash:report', (file) => { const r = crash.list().find((x) => x.file === file); if (r) shell.openExternal(crash.issueUrl(r)); });

  // Images
  h('images:status', () => images.status());
  h('images:install', (preset) => images.install((p) => send('deps:progress', { dep: 'images', p }), preset));

  // Voice
  // Fabro Anywhere (phones)
  h('anywhere:status', () => anywhere.status());
  h('anywhere:pairStart', () => anywhere.pairStart());
  h('anywhere:pairStop', () => anywhere.pairStop());
  h('anywhere:revoke', (id) => anywhere.revoke(id));
  h('anywhere:rename', (id, name) => anywhere.rename(id, name));
  h('anywhere:configure', (patch) => anywhere.configure(patch || {}));
  const asks = new Map();
  h('anywhere:reply', (id, value) => { const r = asks.get(id); if (r) { asks.delete(id); r(value); } return true; });
  anywhere.init({
    emit: (ch, d) => send(ch, d),
    ask: (name) => new Promise((resolve) => {
      if (!win || win.isDestroyed()) return resolve(null);
      const id = Math.random().toString(36).slice(2);
      asks.set(id, resolve);
      win.webContents.send('anywhere:ask', { id, name });
      setTimeout(() => { if (asks.delete(id)) resolve(null); }, 2000);
    }),
  });

  h('voice:status', () => voice.status());
  h('voice:install', () => voice.install((p) => send('deps:progress', { dep: 'voice', p }), { lang: S().language && S().language !== 'auto' ? S().language : app.getLocale().slice(0, 2) }));
  h('voice:stt', (wav, o) => voice.stt(wav, o));
  h('voice:warm', () => voice.warm());
  h('voice:tts', (text, o) => voice.tts(text, o));
  h('voice:sys', () => false); // the system voice is spoken by the page itself (Fabro Anywhere: by the phone)
  h('voice:setVoice', (id) => voice.setVoice(id, (p) => send('deps:progress', { dep: 'voice', p })));
  h('voice:setWhisper', (size) => voice.setWhisper(size, (p) => send('deps:progress', { dep: 'voice', p })));
  h('voice:setVocab', (text) => voice.setVocab(text));

  // Projects
  h('projects:list', () => db.listProjects());
  h('projects:get', (id) => db.getProject(id));
  h('projects:save', (p) => db.saveProject({ ...p, id: p.id || 'prj-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }));
  h('projects:delete', (id) => rag.removeProject(id));
  h('projects:addFiles', async (id, paths) => {
    if (!paths || !paths.length) {
      const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Documents', extensions: ['pdf', 'docx', 'xlsx', 'pptx', 'odt', 'txt', 'md', 'csv', 'json', 'html', 'htm', 'js', 'ts', 'py', 'java', 'c', 'cpp', 'cs', 'go', 'rs', 'rb', 'php', 'lua', 'luau', 'css', 'xml', 'yml', 'yaml', 'toml', 'sql', 'tex', 'srt'] }, { name: '*', extensions: ['*'] }] });
      if (r.canceled) return db.getProject(id);
      paths = r.filePaths;
    }
    return rag.addFiles(id, paths);
  });
  h('projects:addText', (id, name, text) => rag.addText(id, name, text));
  h('projects:removeFile', (id, fileId) => rag.removeFile(id, fileId));
  h('projects:search', (id, q) => rag.search(id, q, 8));
  h('projects:ragStatus', () => rag.status());
  h('projects:reindex', (id) => rag.embedProject(id));

  // Code mode
  h('code:open', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const i = await code.info(r.filePaths[0]); code.watch(i.root); return i;
  });
  // Intelligent UI: a photo for <img data-photo="…">, and pictures saved by web_images (fabro-img:<id>)
  h('iui:photo', async (q) => { try { const r = await require('./kit').searchPhotos(String(q || '').slice(0, 120), 4); return r[0] || null; } catch { return null; } });
  h('iui:img', (ref) => { const m = /^fabro-img:[a-f0-9]{8,40}$/.exec(String(ref || '')); return m ? require('./kit').resolveImgs(m[0]) : null; });
  h('code:create', async (o) => { const i = await code.info(require('./code-new').create(o)); code.watch(i.root); return i; });
  h('code:info', async (root) => { const i = await code.info(root); code.watch(root); return i; });
  h('code:close', () => { code.watch(null); return true; });
  h('code:recent', () => code.recent());
  h('code:tree', (root, rel) => code.tree(root, rel));
  h('code:status', (root) => code.status(root));
  h('code:read', (root, rel) => code.readFile(root, rel));
  h('code:write', (root, rel, content) => code.writeFile(root, rel, content));
  h('code:diff', (convId, root, rel) => code.fileDiff(convId, root, rel));
  h('code:changes', (convId) => code.sessionChanges(convId));
  h('code:revert', (convId, turnId) => code.revert(convId, turnId));
  h('code:git', (root, action, arg) => code.gitAction(root, action, arg));
  h('code:branches', (root) => code.branches(root));
  h('code:log', (root) => code.log(root));
  h('code:run', (root, command, kind) => code.run(root, command, kind));
  h('code:kill', (id) => code.kill(id));
  h('code:project', (root, patch) => code.setProject(root, patch));
  h('code:preview', (root, rel) => code.previewUrl(root, rel));
  h('search:test', async (q) => tools.webSearch(q || 'Fabro AI', {}));
  h('mcp:view', () => mcp.view());
  h('mcp:add', (cfg) => mcp.add(cfg));
  h('mcp:remove', (id) => mcp.remove(id));
  h('mcp:toggle', (id, on) => mcp.toggle(id, on));
  h('mcp:signin', (id) => mcp.signIn(id));
  h('mcp:reconnect', async (id) => { const c = ((store.getSettings().mcp || {}).servers || []).find((x) => x.id === id); return c ? mcp.connect(c) : mcp.view(); });
  h('mcp:claudeConfig', () => mcp.readClaudeConfig());
  h('mcp:importClaude', (names) => mcp.importClaude(names));
  h('skills:list', () => skills.scan());
  h('skills:toggle', (name, on) => skills.setEnabled(name, on));
  h('skills:create', (o) => skills.create(o.name, o.description, o.body));
  h('skills:openFolder', () => { const d = skills.dirs()[0]; require('fs').mkdirSync(d, { recursive: true }); shell.openPath(d); });
  skillImport.init(ipcMain, send, () => win); require('./mcpeasy').init(ipcMain); // easy skill import + easy MCP add (docs/v02/api-install.md)

  h('updater:check', () => updater.check());
  h('updater:install', () => updater.install());

  // Extension modes (projects / agent / code) — wired in a later version.
  h('modes:install', async (mode) => ({ ok: false, mode, reason: 'coming_soon' }));

  h('link:ready', () => { rendererReady = true; const l = pendingLink; pendingLink = null; if (l) setTimeout(() => win && win.webContents.send('app:deeplink', l), 300); const sf = pendingSkill; pendingSkill = null; if (sf) setTimeout(() => win && win.webContents.send('skillimport:open', { path: sf }), 400); return true; });
  h('shell:open', (url) => { if (/^https?:/.test(url)) shell.openExternal(url); });
  h('shell:openPath', (p) => { if (typeof p === 'string' && require('fs').existsSync(p) && !/\.(exe|bat|cmd|ps1|sh|msi|com|scr|vbs|js|lnk)$/i.test(p)) return shell.openPath(p); });
  h('shell:reveal', (p) => { if (typeof p === 'string' && require('fs').existsSync(p)) shell.showItemInFolder(p); });
  h('window:devtools', () => { if (win) win.webContents.toggleDevTools(); });
  h('window:theme', (dark) => { if (!isMac && win) try { win.setTitleBarOverlay(overlayColors(dark)); } catch {} });
  h('window:buttons', (visible) => { if (isMac && win) win.setWindowButtonVisibility(!!visible); });
}

app.whenReady().then(async () => {
  // Accounts: migrate a pre-accounts install once, show the picker when needed, point paths.dataDir() at the account.
  await accounts.boot({ hidden: process.argv.includes('--hidden') });
  accounts.setEmitter((ch, d) => send(ch, d));
  store.init();
  tasks.init(send);
  require('./wakeups').init(ipcMain, send); require('./devlab').register(ipcMain); require('./notebook').init(ipcMain); require('./guides').init(ipcMain); require('./sysprompts').init(ipcMain, send, { dialog, getWindow: () => win }); // smart prompt: AI notebook, guides, personal prompts
  crash.init(() => win);
  require('./engines').configure({ deps: process.env.FABRO_DEPS || path.join(app.getPath('userData'), 'deps'), python: async (prog) => { await python.install((p) => prog(p * 0.4)); return python.pyPath(); } });
  searxng.configure({ deps: process.env.FABRO_DEPS || path.join(app.getPath('userData'), 'deps'), python: async (prog) => { await python.install((p) => prog(p * 0.3)); return python.pyPath(); } });
  // 0.1.9: SearXNG becomes the default search engine (DuckDuckGo stays the fallback).
  if (!(S().search || {}).v2) await store.setSettings({ search: { engine: (S().search || {}).engine === 'duckduckgo' ? 'searxng' : (S().search || {}).engine, v2: true } });
  try { db.init(); } catch (e) { console.error('db init failed', e); }
  exporter.handleProtocol();
  await providers.migrate();
  if (!isMac) Menu.setApplicationMenu(null);
  registerIpc();
  require('./myfabro').init(ipcMain); // v0.2 Mon Fabro: memory entries, profile, timeline, reminders, skill ideas
  require('./modelfinder').init(ipcMain); require('./modeltiers').init(ipcMain); // v0.2 models: find a model in plain words, light/medium/complex tiers
  require('./resources').init(ipcMain, send); require('./storage').init(ipcMain, send); // v0.2 perf: Resources screen data + slow-disk advice
  models.init((p) => send('models:progress', p));
  // Instant start: the window opens now; hardware detection and the engine start behind it.
  createWindow();
  accounts.handoff(win);
  // modest computer, nothing downloaded yet: the free cloud answers until a local model is there (the interface
  // refreshes its model list when this is done)
  (async () => { try { const [sp, loc] = await Promise.all([system.getSpecs(), models.listLocal ? models.listLocal() : []]); await providers.autoFree(sp, loc.length > 0); send('models:progress', { providers: true }); } catch (e) { console.warn('autoFree', e.message); } })();
  // First model chosen in the Windows installer: start its download once, into the chosen disk.
  const fm = S().firstModel;
  if (fm && fm.catalogId) {
    (async () => {
      const inst = await models.installed();
      if (!inst.local.length && !inst.downloads.length) await models.download({ repo: fm.repo, catalogId: fm.catalogId, library: fm.library && fm.library.id !== 'default' ? fm.library.id : undefined });
      await store.setSettings({ firstModel: null });
    })().catch((e) => console.error('first model', e));
  }
  await engine.init((s) => send('engine:status', s));
  localapi.init((st) => send('localapi:status', st)).catch(() => {});
  setTimeout(() => engine.preloadAll(async () => (await models.installed()).local).catch(() => {}), 2500);
  updater.init(send);
  // `fabro code` in a terminal talks to this app (same engine, sessions, permissions)
  try { const cli = require('./cli-bridge'); cli.start(); cli.ensureCommand().catch(() => {}); } catch (e) { console.error('cli bridge', e); }
  browser.init(win, send);
  computer.init({ getMain: () => win });
  mcp.init(send);
  code.init(send);
  rag.init(send);
  voice.init(async (prog) => { await python.install(prog); return python.pyPath(); });
  desktop.init(() => win, (ch, fn) => ipcMain.handle(ch, (_e, ...a) => fn(...a)));
  mods.init({ win: () => win, quick: () => desktop.getQuick() });
  win.webContents.on('did-start-loading', () => { rendererReady = false; });
  if (process.argv.includes('--hidden')) win.once('ready-to-show', () => win.hide());
  system.getSpecs(); // warm cache

  if (store.getSettings().autoUpdate) {
    const engineUpdate = () => engine.checkUpdate().then((r) => {
      if (r && r.updated) desktop.notify(desktop.tr('engUpdT'), desktop.tr('engUpdB').replace('{v}', r.version));
    }).catch(() => {});
    setTimeout(() => { updater.check(); engineUpdate(); }, 10000);
    setInterval(engineUpdate, 6 * 3600 * 1000);
  }
});

app.on('window-all-closed', () => { if (!isMac || !accounts.isOpen()) app.quit(); });
app.on('activate', () => { if (win) desktop.showMain(); else if (accounts.isOpen()) createWindow(); });
app.on('before-quit', () => { require('./wakeups').stopAll(); computer.shutdown();  engine.stop(); require('./engines').stopAll(); searxng.stop(); voice.stop(); runtime.stop(); });
app.on('will-quit', () => { engine.stop(); mcp.stopAll(); db.close(); });
