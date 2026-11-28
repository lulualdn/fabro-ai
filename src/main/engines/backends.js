'use strict';
// The engines Fabro can run, besides llama.cpp (src/main/engine.js, the reference and the fallback).
// Each one says honestly where it runs and what it needs. Checked on 2026-11-28:
// - ik_llama.cpp: fork of llama.cpp, fast on CPU and for MoE split between CPU and GPU. No official Windows build:
//   the user points Fabro to their own llama-server (same command line as llama.cpp).
// - MLX (mlx-lm): Apple Silicon only. `python -m mlx_lm.server --model <hf repo>`; models from mlx-community.
// - LiteRT-LM: Google's engine for small models (CPU, GPU, NPU). `litert-lm serve` (OpenAI-compatible, default
//   port 9379, model chosen per request from its local registry); models are .litertlm files imported with
//   `litert-lm import --from-huggingface-repo=litert-community/<repo> <file> <alias>`.
// - Strata (github.com/Niko1221/Strata, MIT): runs very large MoE models (Qwen3.8-Flash-Next…) split between the
//   graphics card, RAM and SSD. Its own app and models; OpenAI-compatible server on 127.0.0.1:8080. No external
//   security audit: installed only after the user says yes. RAM: 32 GB (Coder), 48–64 GB for the big packs.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, spawn } = require('child_process');
const proc = require('./proc');

let cfg = { deps: path.join(os.tmpdir(), 'fabro-deps'), python: null };
function configure(c) { cfg = { ...cfg, ...c }; }
const settings = () => { try { return require('../store').getSettings().engines || {}; } catch { return {}; } };
const setSettings = (patch) => require('../store').setSettings({ engines: { ...settings(), ...patch } });
const win = process.platform === 'win32';
const venvBin = (dir, name) => path.join(dir, 'venv', win ? 'Scripts' : 'bin', name + (win ? '.exe' : ''));
const run = (cmd, args, opts = {}) => new Promise((ok, ko) => execFile(cmd, args, { windowsHide: true, maxBuffer: 16 << 20, timeout: opts.timeout || 30 * 60000, ...opts }, (e, so, se) => (e ? ko(Object.assign(e, { detail: String(se || so).slice(-800) })) : ok(String(so)))));
const ctxOf = (m) => { try { return ((require('../store').getSettings().modelProfiles || {})[m.id] || {}).ctx || 8192; } catch { return 8192; } };

// The model's base name, from its Hugging Face repo or name: "unsloth/gemma-4-E4B-it-GGUF" → "gemma-4-E4B"
function baseName(m) {
  const r = String(m.repo || '').split('/').pop() || String(m.name || '').split(' · ')[0];
  return r.replace(/-GGUF$/i, '').replace(/[-_](it|instruct|chat)$/i, '').replace(/\s+/g, '-');
}
async function hfFind(author, m, pick) {
  const q = baseName(m); if (!q) return null;
  const r = await fetch(`https://huggingface.co/api/models?author=${author}&search=${encodeURIComponent(q)}&sort=downloads&limit=20`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) return null;
  const list = (await r.json()).map((x) => x.id || x.modelId).filter(Boolean);
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const want = norm(q);
  const ok = list.filter((id) => norm(id.split('/')[1]).includes(want));
  return pick ? pick(ok) : ok[0] || null;
}
async function pyVenv(dir, pkgs, onProgress) {
  if (fs.existsSync(path.join(dir, 'ok'))) return;
  if (!cfg.python) throw new Error('Python is not available.');
  const py = await cfg.python((p) => onProgress(p * 0.4));
  fs.mkdirSync(dir, { recursive: true });
  await run(py, ['-m', 'venv', path.join(dir, 'venv')]);
  onProgress(0.5);
  await run(venvBin(dir, 'python'), ['-m', 'pip', 'install', '--disable-pip-version-check', '--prefer-binary', '-U', ...pkgs], { env: { ...process.env, PIP_NO_INPUT: '1' } });
  fs.writeFileSync(path.join(dir, 'ok'), new Date().toISOString());
  onProgress(1);
}
const pipVersion = async (dir, pkg) => { try { const o = await run(venvBin(dir, 'python'), ['-m', 'pip', 'show', pkg], { timeout: 20000 }); return (o.match(/^Version:\s*(.+)$/m) || [])[1] || ''; } catch { return ''; } };

const B = {
  llamacpp: {
    id: 'llamacpp', name: 'llama.cpp', kind: 'gguf', experimental: false,
    note: 'Reference and fallback. Fabro also tries MTP, n-gram and DFlash on it when the build and the model allow it.',
    noteFr: 'La référence et le repli. Fabro y essaie aussi MTP, n-gram et DFlash quand la version et le modèle le permettent.',
    available: () => ({ ok: true }),
    installed: () => true,
    supports: () => true,
  },

  ik_llama: {
    id: 'ik_llama', name: 'ik_llama.cpp', kind: 'gguf', experimental: true,
    note: 'Fork of llama.cpp, often faster on the processor and for MoE models split between processor and graphics card. No official Windows build: choose your own llama-server.',
    noteFr: 'Variante de llama.cpp, souvent plus rapide sur le processeur et pour les modèles MoE répartis entre processeur et carte graphique. Pas de version Windows officielle : choisis ton propre llama-server.',
    available: () => ({ ok: true }),
    bin: () => { const b = (settings().ik_llama || {}).bin; return b && fs.existsSync(b) ? b : ''; },
    installed() { return !!this.bin(); },
    supports: (m) => !!(m && m.path),
    async version() { try { return (await run(this.bin(), ['--version'], { timeout: 20000 }).catch((e) => e.detail || '')).split('\n').find((l) => /version|build/i.test(l)) || 'custom'; } catch { return 'custom'; } },
    async setBin(bin, extra = '') { if (!bin || !fs.existsSync(bin)) throw new Error('File not found'); setSettings({ ik_llama: { bin, extra: String(extra || '') } }); return true; },
    async ensure(m) {
      const s = settings().ik_llama || {}; const extra = String(s.extra || '').split(/\s+/).filter(Boolean);
      const inst = await proc.ensure({ key: 'ik:' + m.id, label: 'ik_llama.cpp', cmd: this.bin(), cwd: path.dirname(this.bin()), model: m.name, timeoutMs: 10 * 60000,
        args: (p) => ['-m', m.path, '--host', '127.0.0.1', '--port', String(p), '-c', String(ctxOf(m)), '-ngl', '999', '--jinja', ...extra] });
      return { base: `http://127.0.0.1:${inst.port}/v1`, model: m.name, inst };
    },
  },

  mlx: {
    id: 'mlx', name: 'MLX', kind: 'hf', experimental: true,
    note: 'Apple’s engine for Mac with Apple Silicon. Uses its own copy of the model (mlx-community, 4-bit), downloaded the first time.',
    noteFr: 'Le moteur d’Apple pour les Mac Apple Silicon. Il utilise sa propre copie du modèle (mlx-community, 4 bits), téléchargée la première fois.',
    available: () => (process.platform === 'darwin' && process.arch === 'arm64' ? { ok: true } : { ok: false, why: 'Mac with Apple Silicon only', whyFr: 'Mac Apple Silicon seulement' }),
    dir: () => path.join(cfg.deps, 'mlx'),
    installed() { return fs.existsSync(path.join(this.dir(), 'ok')); },
    async install(onProgress = () => {}) { await pyVenv(this.dir(), ['mlx-lm'], onProgress); },
    version() { return pipVersion(this.dir(), 'mlx-lm'); },
    supports: (m) => !!(m && (m.repo || m.name)),
    async repoFor(m) {
      const s = settings().mlx || {}; const map = s.repos || {};
      if (map[m.id]) return map[m.id];
      const r = await hfFind('mlx-community', m, (l) => l.find((id) => /4bit/i.test(id)) || l[0]);
      if (r) setSettings({ mlx: { ...s, repos: { ...map, [m.id]: r } } });
      return r;
    },
    async ensure(m) {
      const repo = await this.repoFor(m); if (!repo) throw Object.assign(new Error('No MLX version of this model'), { code: 'UNSUPPORTED' });
      const inst = await proc.ensure({ key: 'mlx:' + repo, label: 'MLX', cmd: venvBin(this.dir(), 'python'), model: repo, timeoutMs: 40 * 60000,
        args: (p) => ['-m', 'mlx_lm.server', '--model', repo, '--host', '127.0.0.1', '--port', String(p)] });
      return { base: `http://127.0.0.1:${inst.port}/v1`, model: repo, inst };
    },
  },

  litert: {
    id: 'litert', name: 'LiteRT-LM', kind: 'hf', experimental: true,
    note: 'Google’s engine for small models (Gemma), on processor, graphics card or NPU. Uses .litertlm files from litert-community.',
    noteFr: 'Le moteur de Google pour les petits modèles (Gemma), sur processeur, carte graphique ou NPU. Il utilise les fichiers .litertlm de litert-community.',
    available: () => (['win32', 'darwin', 'linux'].includes(process.platform) ? { ok: true } : { ok: false, why: 'Windows, macOS or Linux', whyFr: 'Windows, macOS ou Linux' }),
    dir: () => path.join(cfg.deps, 'litert'),
    installed() { return fs.existsSync(path.join(this.dir(), 'ok')); },
    async install(onProgress = () => {}) { await pyVenv(this.dir(), ['litert-lm'], onProgress); },
    version() { return pipVersion(this.dir(), 'litert-lm'); },
    supports: (m) => /gemma/i.test(String((m && (m.repo || m.name)) || '')),
    async fileFor(m) {
      const s = settings().litert || {}; const map = s.models || {};
      if (map[m.id]) return map[m.id];
      const repo = await hfFind('litert-community', m); if (!repo) return null;
      const j = await (await fetch(`https://huggingface.co/api/models/${repo}`, { signal: AbortSignal.timeout(15000) })).json();
      const file = ((j.siblings || []).map((x) => x.rfilename).filter((f) => /\.litertlm$/i.test(f)).sort((a, b) => a.length - b.length))[0];
      if (!file) return null;
      const entry = { repo, file, alias: ('fabro-' + baseName(m)).toLowerCase().replace(/[^a-z0-9-]/g, '-'), imported: false };
      setSettings({ litert: { ...s, models: { ...map, [m.id]: entry } } });
      return entry;
    },
    async ensure(m) {
      const f = await this.fileFor(m); if (!f) throw Object.assign(new Error('No LiteRT-LM version of this model'), { code: 'UNSUPPORTED' });
      const bin = venvBin(this.dir(), 'litert-lm');
      if (!f.imported) {
        await run(bin, ['import', `--from-huggingface-repo=${f.repo}`, f.file, f.alias], { timeout: 60 * 60000 });
        const s = settings().litert || {}; setSettings({ litert: { ...s, models: { ...(s.models || {}), [m.id]: { ...f, imported: true } } } });
      }
      const inst = await proc.ensure({ key: 'litert', label: 'LiteRT-LM', cmd: bin, model: f.alias, timeoutMs: 5 * 60000, args: (p) => ['serve', '--host', '127.0.0.1', '--port', String(p)] });
      return { base: `http://127.0.0.1:${inst.port}/v1`, model: f.alias, inst };
    },
  },

  strata: {
    id: 'strata', name: 'Strata', kind: 'app', experimental: true,
    note: 'Runs very large MoE models (Qwen3.8-Flash-Next…) split between graphics card, RAM and SSD. Its own app and models. No external security audit.',
    noteFr: 'Fait tourner de très gros modèles MoE (Qwen3.8-Flash-Next…) répartis entre carte graphique, RAM et SSD. Sa propre app et ses modèles. Pas d’audit de sécurité externe.',
    async available(specs) {
      if (!['win32', 'linux', 'darwin'].includes(process.platform) || (process.platform === 'darwin' && process.arch !== 'arm64')) return { ok: false, why: 'Windows x64, Linux x64 or Mac with Apple Silicon', whyFr: 'Windows x64, Linux x64 ou Mac Apple Silicon' };
      const ram = Math.round((specs && specs.ramGB) || os.totalmem() / 1e9);
      if (ram < 30) return { ok: false, why: `Needs at least 32 GB of RAM (this PC: ${ram} GB)`, whyFr: `Il faut au moins 32 Go de RAM (ce PC : ${ram} Go)` };
      return { ok: true, why: ram < 46 ? `With ${ram} GB of RAM: the Coder pack only` : ram < 62 ? `With ${ram} GB of RAM: the smaller packs` : '', whyFr: ram < 46 ? `Avec ${ram} Go de RAM : le pack Coder seulement` : ram < 62 ? `Avec ${ram} Go de RAM : les plus petits packs` : '' };
    },
    base: 'http://127.0.0.1:8080/v1',
    async running() { try { const r = await fetch('http://127.0.0.1:8080/health', { signal: AbortSignal.timeout(1500) }); return r.ok; } catch { return false; } },
    cli() {
      const names = win ? ['strata.exe', 'strata.cmd'] : ['strata'];
      const dirs = [...String(process.env.PATH || '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin'), path.join(os.homedir(), '.strata', 'bin'), win ? path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Strata') : ''].filter(Boolean);
      for (const d of dirs) for (const n of names) { const f = path.join(d, n); if (fs.existsSync(f)) return f; }
      return '';
    },
    installed() { return !!this.cli(); },
    supports: () => false, // its own models only
    // The official install script, after the user's yes (asked in the window).
    async install(onProgress = () => {}) {
      onProgress(0.05);
      const url = `https://github.com/Niko1221/Strata/releases/latest/download/install.${win ? 'ps1' : 'sh'}`;
      const dest = path.join(cfg.deps, 'strata-install.' + (win ? 'ps1' : 'sh')); fs.mkdirSync(cfg.deps, { recursive: true });
      await require('../download').downloadFile(url, dest);
      onProgress(0.2);
      if (win) await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', dest], { timeout: 60 * 60000 });
      else await run('sh', [dest], { timeout: 60 * 60000 });
      onProgress(1);
    },
    async start() {
      if (await this.running()) return true;
      const cli = this.cli(); if (!cli) throw new Error('Strata is not installed');
      const p = spawn(cli, ['launch'], { detached: true, stdio: 'ignore', windowsHide: false }); p.unref();
      return true;
    },
  },
};
const list = () => Object.values(B);
const get = (id) => B[id] || null;
module.exports = { configure, list, get, baseName, hfFind, settings, setSettings };
