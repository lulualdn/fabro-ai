// The ported modules sometimes ask Electron for folders: answer from the Rust paths. Anything else is absent.
const P = () => self.__fabroPaths;
module.exports = {
  app: {
    getPath: (n) => ({ userData: P().shared, home: P().home, temp: P().temp, documents: P().output.replace(/[\\/]Fabro$/, '') })[n] || P().shared,
    getVersion: () => self.__fabroVersion || '0.3.0', isPackaged: true, on() {}, whenReady: () => Promise.resolve(),
  },
  ipcMain: { handle: (ch, fn) => self.ipc.handle(ch, fn), on: (ch, fn) => self.ipc.handle(ch, (e, ...a) => fn(e, ...a)) },
  BrowserWindow: { getAllWindows: () => [] },
  shell: { openExternal: (u) => self.ui('shell:open', u), openPath: (p) => self.ui('shell:openPath', p) },
};
