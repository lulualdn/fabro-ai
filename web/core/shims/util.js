module.exports = {
  promisify: (fn) => (...a) => new Promise((res, rej) => fn(...a, (e, v) => (e ? rej(e) : res(v)))),
  inspect: (v) => { try { return JSON.stringify(v); } catch { return String(v); } },
  format: (...a) => a.map(String).join(' '),
  TextEncoder, TextDecoder,
};
