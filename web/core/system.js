// Hardware (0.3): detected by the Rust host (src-tauri/src/sys.rs, port of 0.2's system.js). Same API.
// In plain Node (tests) the 0.2 implementation is used as is.
if (typeof self === 'undefined' || !self.host) { module.exports = require('./system-node'); } else {
  let specsP = null, topoP = null, ramAt = 0, ram = 0;
  const getSpecs = () => (specsP = specsP || self.host.call('sys.specs'));
  // Pure: same rules as Rust shape_topology (kept for the tests and the governor).
  const shapeTopology = require('./system-node').shapeTopology;
  const cpuTopology = () => (topoP = topoP || getSpecs().then((s) => ({ logical: s.cpu.threads, physical: s.cpu.physical, perf: s.cpu.perf, eff: s.cpu.eff, smt: s.cpu.threads > s.cpu.physical, hybrid: !!s.cpu.hybrid, source: 'host' })));
  async function availableRamGB() {
    if (Date.now() - ramAt < 3000) return ram;
    ram = await self.host.call('sys.ramAvailable'); ramAt = Date.now(); return ram;
  }
  module.exports = { getSpecs, cpuTopology, availableRamGB, shapeTopology };
}
