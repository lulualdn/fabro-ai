// Port of 0.2's paths.js. The Rust host decides the folders (account switch = window reload), so they are
// read once. In plain Node (tests), FABRO_DATA plays the same role.
const path = require('path');
const P = () => (typeof self !== 'undefined' && self.__fabroPaths) || {
  shared: process.env.FABRO_DATA, data: process.env.FABRO_DATA_ACCOUNT || process.env.FABRO_DATA,
  output: path.join(require('os').homedir(), 'Documents', 'Fabro'),
};
const sharedDir = () => P().shared;
const dataDir = () => P().data || P().shared;
const inData = (...p) => path.join(dataDir(), ...p);
const inShared = (...p) => path.join(sharedDir(), ...p);
const outputDir = () => P().output;
const accountId = () => P().account || process.env.FABRO_ACCOUNT || null;
module.exports = { sharedDir, dataDir, inData, inShared, outputDir, accountId };
