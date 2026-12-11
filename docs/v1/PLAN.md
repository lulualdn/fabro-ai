# Fabro 0.3 « Socle » — plan 1.0 (à valider)

## 1. Choix d'architecture à trancher

Le code à garder côté « main » fait ~9 000 lignes de JS Node (agent, sysprompt, context, myfabro, notebook,
guides, skills, MCP, office, searxng, tools). Le porter en Rust = réinventer. Deux options :

| | A. **Worker JS dans la webview** (reco) | B. Sidecar Node |
|---|---|---|
| Où tourne l'agent | Web Worker dédié (`core-worker`), hors thread UI | process Node à part |
| Accès système | via commandes Rust (`host.fs`, `host.spawn`, `host.http`) | Node natif |
| RAM | +~15 Mo | +40-60 Mo + binaire Node ~40 Mo |
| Démarrage | rien à lancer | lancer Node (~150-300 ms) |
| Travail | remplacer `require('fs'/'child_process'/'electron')` par un shim `host` (~70 appels) | quasi rien |

A tient les critères (< 150 Mo, < 1 s) ; B est plus rapide à porter mais les met en danger.
**Reco : A.** Le Worker garde la logique telle quelle (CommonJS → ESM, shim `host`).

## 2. Rust (src-tauri) vs JS (webview)

**Rust** (`src-tauri/src/`)
- `engine/` : sidecar `llama-server` (port d'`engine.js`, `engines/`), Ollama en option, lecture du `--help`,
  MoE `--n-cpu-moe`, KV `q8_0` si ça donne plus de contexte.
- `tune/` : `autotune.js`, `arena.js`, `governor.js`, `system.js` (VRAM/RAM/CPU), bench disque, bench 1er lancement.
- `gguf.rs`, `storage.rs` (disque, modèles), `memory.rs`.
- `db/` : SQLite unique (rusqlite bundled + FTS5 + sqlite-vec), remplace `store.js` + `db.js`. Données par compte.
- `download.rs` : reprenable (Range + `.part` + sha256).
- `accounts/` : registre, vault, mot de passe (port d'`accounts/`).
- `migrate/` : 0.2 → 0.3 (convs, comptes, réglages, artefacts, conversion ancien Kit), vérif avant suppression.
- `host/` : fs limité aux dossiers autorisés, spawn (MCP stdio, SearXNG, Python), HTTP sans CORS, notifications.
- `updater` : plugin Tauri signé.

**JS webview**
- `ui/` : nouvelle interface (après maquette ⏸), thèmes = mods, motion, a11y, icônes, stream-render, i18n,
  Intelligent UI, voix (voice-core/local/fx + workers STT/TTS), office (convertisseurs).
- `core/` (Web Worker) : chat loop, agent/, sysprompt/ (avec `freeze.js`), context/, prompts, myfabro, notebook,
  guides, skills*, mcp*, searxng (client), tools, tasks, wakeups, images, maps, usage.
- Pas portés en 0.3 (gardés en archive dans l'arbre, branchés plus tard) : `computer/`, `anywhere/`, `desktop.js`,
  `localapi.js` (serveur HTTP → Rust en 0.4 si besoin).

## 3. Arborescence cible

```
src-tauri/            Cargo, tauri.conf.json, capabilities/, src/{engine,tune,db,accounts,migrate,host,download}/
web/
  index.html          un seul point d'entrée
  ui/                 app, sidebar, chatbar, settings/(5 sections), models, artifacts, mods, debug (0.4)
  ui/styles/          tokens.css + 1 fichier par vue ; themes/ (CLI livré, Halloween en option)
  core/               worker.js + logique portée (agent/, sysprompt/, context/, …)
  shared/             i18n, icons-data, stream-render, intelligent-ui*, motion, a11y
  voice/              voice-core, voice-local, voice-fx, workers
  office/
presets/              4 fiches modèles Fabro (JSON : base, licence, temp, ctx, prompt, outils)
installer/            gardé, mode update = barre seule
scripts/              tests portés (Node pour core/, Playwright sur `tauri dev` pour e2e)
site/workers/feedback (0.4, non déployé)
```

## 4. Suppressions (après extraction)

Selon la liste de la demande. Archive Fabro Code dans `fabro-code-archive` (depuis `main`). `electron` et
`electron-builder` sortent du `package.json` quand Tauri démarre.

## 5. Ordre de travail 1.1

1. Squelette Tauri + Worker + shim `host`, fenêtre vide < 1 s. 2. DB SQLite + comptes. 3. Moteur + bench.
4. Téléchargements + presets. 5. Migration. 6. Maquette UI ⏸. 7. UI. 8. Tests + critères.

## 6. Points de risque

- Webview Linux (WebKitGTK) : voix/WebGPU plus limitées que Chromium → STT/TTS en WASM, à tester sous Win (WebView2).
- sqlite-vec : extension compilée statiquement (crate `sqlite-vec`), OK sur les 3 OS.
- Build Mac universel non testable ici (pas de Mac) : CI GitHub seulement.

## Phrase d'accueil (Nouveau chat)

- Écrite par Fabro Chat en tâche de fond, gardée en cache, refaite au plus une fois par jour. Affichage instantané.
- Le type de phrase est tiré **au hasard** (`Math.random`) à chaque génération :
  - projet : « Prêt à reprendre *Cahier Web*, Lulu ? » (projets et sujets les plus fréquents) ;
  - jour de l'année : fêtes, saisons, rentrée (« Encore deux semaines avant Noël. On avance sur quoi ? ») ;
  - blague courte et gentille.
- Repli sans modèle ni historique : « Bonjour Lulu. »
- Désactivable dans Mon Fabro. Rien ne quitte l'ordinateur.
