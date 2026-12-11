// Settings (port of 0.2's store.js) kept in SQLite: the account's fabro3.sqlite (table settings) and the machine's
// machine3.sqlite for the keys shared by every account. Same API: init(), getSettings(), setSettings(patch).
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const paths = require('../paths');

const DEFAULTS = {
  language: 'auto',            // 'auto' or a language code
  theme: 'system',             // system | light | dark
  skin: { id: 'fabro', user: [], keys: 'auto' }, // app theme (renderer/themes.js): id, imported themes, keyboard navigation auto|on|off
  sidebarCollapsed: false,
  selectedModel: null,         // { backend:'local', id } | { backend:'provider', provider, model } — null: the Fabro preset chosen by the first-run tune
  chatMode: 'chat',            // 0.3: chat | agent-basic | agent-ultra (agent modes arrive in 0.4)
  motion: true,                // short animations (off = none at all)
  providers: { enabled: false, list: [] }, // external providers (OpenAI, Anthropic, Ollama, LM Studio…)
  hfToken: '',
  engine: { ctx: 8192, gpuLayers: -1, threads: 0, flashAttn: 'auto', kvType: 'auto', cpuMoe: 'auto', idleMinutes: 30, energy: 'auto', multiModel: true }, // gpuLayers -1 = auto
  limits: { threads: 'auto', ramHeadroomGB: 'auto', vramHeadroomGB: 'auto', maxGenerations: 1, unloadOnPressure: true, batteryBackoff: true, priority: 'auto', allowSwap: false, autotune: true }, // resource governor (governor.js)
  modelTiers: { overrides: {}, prefer: { light: null, medium: null, complex: null } }, // light / medium / complex per model + preferred model per tier (modeltiers.js)
  modelProfiles: {},           // per-model overrides: ctx, gpuLayers, threads, kvType, preload, idleMinutes, gen…
  libraries: [], defaultLibrary: 'default',
  downloads: { maxConcurrent: 1, limitMBps: 0 },
  localApi: { enabled: false, port: 11500, key: '', lan: false },
  gen: { temperature: 0.7, topP: 0.95, maxTokens: 4096, systemPrompt: '', reasoning: 'auto' },
  autoUpdate: true,
  devMode: false,              // banner + devtools (opt-in since the public release)
  installedModes: ['chat'],
  closeToTray: true,           // the window's close button hides Fabro in the tray
  trayHintShown: false,
  hotkey: { enabled: true, accelerator: 'Control+Super+Space', copilotKey: true },
  quickTarget: 'current',      // quick bar: 'current' conversation or 'new'
  search: { engine: 'searxng', searxngUrl: '', duckyUrl: '', searxngDeclined: false, v2: true },   // web search tool (SearXNG by default)
  chatTools: { webSearch: true, fetch: true },     // tools allowed in chat mode
  memory: { enabled: true, auto: true },           // use / generate memories
  styles: [], activeStyle: 'default',              // response styles (built-in + learned)
  autoTitle: true,
  telemetry: { crashReports: false },             // nothing is sent; opt-in offers a GitHub report after a crash
  reduceMotion: false,
  agent: { enabled: true, folders: [], permissions: {}, disabledTools: [] },
  // Computer Use: the AI sees the screen and uses the mouse and keyboard (asked once per conversation)
  computer: { enabled: true, confirm: true, hideFabro: true, speed: 'natural', ocr: 'auto', width: 1280, overlay: true },
  mods: { enabled: { agents: true } },
  mcp: { servers: [] },
  skills: { disabled: [], extraDirs: [] },
  advanced: { personalPrompts: false, location: '' }, // personal system prompts replace the smart prompt; city for {{location}}
};

// Machine-wide keys: one value for every account on this computer.
const SHARED_KEYS = ['engine', 'modelProfiles', 'libraries', 'defaultLibrary', 'downloads', 'autoUpdate', 'firstModel', 'tune'];
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const ATOMIC = new Set(['selectedModel']); // replaced as a whole, never deep-merged
function merge(base, patch) {
  const out = { ...base };
  for (const k of Object.keys(patch || {})) out[k] = !ATOMIC.has(k) && isObj(base[k]) && isObj(patch[k]) ? merge(base[k], patch[k]) : patch[k];
  return out;
}

let settings = null, acc = null, mach = null;
const KV = 'CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)';
function open() {
  if (!acc) { acc = require('./db').init(); }
  if (!mach) { mach = new DatabaseSync(path.join(paths.sharedDir(), 'machine3.sqlite')); mach.exec(KV); }
}
const readAll = (db) => Object.fromEntries(db.prepare('SELECT k, v FROM settings').all().map((r) => { try { return [r.k, JSON.parse(r.v)]; } catch { return [r.k, undefined]; } }));

function init() {
  open();
  const own = readAll(acc), shared = readAll(mach);
  for (const k of SHARED_KEYS) delete own[k];
  settings = merge(DEFAULTS, { ...own, ...Object.fromEntries(Object.entries(shared).filter(([k]) => SHARED_KEYS.includes(k))) });
  return settings;
}
const getSettings = () => settings || init();
function setSettings(patch) {
  settings = merge(getSettings(), patch);
  for (const k of Object.keys(patch || {})) {
    const db = SHARED_KEYS.includes(k) ? mach : acc;
    db.prepare('INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)').run(k, JSON.stringify(settings[k]));
  }
  return settings;
}
// For tests and the account switch.
const reset = () => { settings = null; acc = null; mach = null; };

module.exports = { DEFAULTS, SHARED_KEYS, init, getSettings, setSettings, merge, reset };
