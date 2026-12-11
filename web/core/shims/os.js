const P = () => self.__fabroPaths;
module.exports = {
  homedir: () => P().home, tmpdir: () => P().temp, platform: () => P().platform, arch: () => P().arch, EOL: P().platform === 'win32' ? '\r\n' : '\n',
  cpus: () => Array.from({ length: (self.__fabroSpecs && self.__fabroSpecs.cpu.threads) || navigator.hardwareConcurrency || 4 }, () => ({ model: (self.__fabroSpecs && self.__fabroSpecs.cpu.model) || 'CPU' })),
  totalmem: () => ((self.__fabroSpecs && self.__fabroSpecs.ramGB) || 8) * 2 ** 30,
  freemem: () => self.host.callSync('sys.ramAvailable') * 2 ** 30,
  constants: { priority: { PRIORITY_LOW: 'low', PRIORITY_BELOW_NORMAL: 'below', PRIORITY_NORMAL: 'normal', PRIORITY_ABOVE_NORMAL: 'above', PRIORITY_HIGH: 'high', PRIORITY_HIGHEST: 'high' } },
  setPriority: () => {}, loadavg: () => [0, 0, 0], uptime: () => performance.now() / 1000, userInfo: () => ({ username: '' }), hostname: () => 'localhost',
  type: () => ({ win32: 'Windows_NT', darwin: 'Darwin', linux: 'Linux' })[P().platform], release: () => '',
};
