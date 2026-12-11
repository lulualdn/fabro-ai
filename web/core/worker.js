// Fabro's JS core: runs off the UI thread. Ported modules register handlers with `ipcMain.handle` (shim) or
// `self.ipc.handle`; the UI calls them with fabro.invoke(channel, ...args) and receives events from self.ui().
/* global self, importScripts */
importScripts('host.js', 'require.js');

const handlers = new Map();
self.ipc = { handle: (ch, fn) => handlers.set(ch, fn), has: (ch) => handlers.has(ch), call: (ch, ...a) => handlers.get(ch)({ sender: { send: (ev, data) => self.ui(ev, data) } }, ...a) };
self.ui = (channel, data) => self.postMessage({ ev: channel, data });

function setupGlobals(init) {
  self.__fabroPlatform = init.paths.platform;
  self.__fabroPaths = init.paths;
  self.__fabroSpecs = init.specs || null;
  self.__fabroVersion = init.version;
  self.global = self;
  self.Buffer = self.require('buffer').Buffer;
  self.setImmediate = self.setImmediate || ((f, ...a) => setTimeout(f, 0, ...a));
  self.process = {
    platform: init.paths.platform, arch: init.paths.arch, env: { FABRO_WORKER: '1' }, argv: [], pid: 0,
    versions: { fabro: init.version }, cwd: () => init.paths.shared, nextTick: (f, ...a) => queueMicrotask(() => f(...a)),
    on() {}, once() {}, emitWarning() {}, hrtime: { bigint: () => BigInt(Math.round(performance.now() * 1e6)) },
    memoryUsage: () => ({ rss: 0, heapUsed: (performance.memory && performance.memory.usedJSHeapSize) || 0 }),
  };
}

self.onmessage = async (m) => {
  const msg = m.data;
  if (msg.init) {
    try {
      self.host.init(msg.init.base, msg.init.token);
      msg.init.paths = self.host.callSync('sys.paths');
      setupGlobals(msg.init);
      for (const mod of msg.init.modules || []) self.require(mod);
      self.postMessage({ ready: true, paths: msg.init.paths });
    } catch (e) { self.postMessage({ ready: false, error: String(e && e.stack || e) }); }
    return;
  }
  if (msg.id != null) {
    const fn = handlers.get(msg.ch);
    try {
      if (!fn) throw new Error(`No handler for ${msg.ch}`);
      const v = await fn({ sender: { send: (ev, data) => self.ui(ev, data) } }, ...(msg.args || []));
      self.postMessage({ id: msg.id, ok: true, v });
    } catch (e) {
      self.postMessage({ id: msg.id, ok: false, error: String((e && e.message) || e), code: e && e.code });
    }
  }
};
