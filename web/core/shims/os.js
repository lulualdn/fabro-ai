const P = () => self.__fabroPaths;
module.exports = {
  homedir: () => P().home, tmpdir: () => P().temp, platform: () => P().platform, arch: () => P().arch, EOL: P().platform === 'win32' ? '\r\n' : '\n',
  cpus: () => Array.from({ length: (self.__fabroSpecs && self.__fabroSpecs.cpu.threads) || navigator.hardwareConcurrency || 4 }, () => ({ model: (self.__fabroSpecs && self.__fabroSpecs.cpu.model) || 'CPU' })),
  totalmem: () => ((self.__fabroSpecs && self.__fabroSpecs.ramGB) || 8) * 2 ** 30,
  freemem: () => self.host.callSync('sys.ramAvailable') * 2 ** 30,
  type: () => ({ win32: 'Windows_NT', darwin: 'Darwin', linux: 'Linux' })[P().platform], release: () => '',
};
