# Moteurs, atelier et computer use : état et notes (v1)

## Fait

- **Arène, premier tour** (`src/main/arena.js`, Réglages › Modèles › Comparer les moteurs) : llama.cpp seul, + n-gram,
  + MTP si le GGUF a des têtes MTP (`*.nextn_predict_layers`). Les noms d'options sont lus dans `llama-server --help`
  de la build installée (ils ont changé : `--spec-type mtp` → `draft-mtp`, `--draft-max` → `--spec-draft-n-max`).
  Mesures : premier mot, tok/s sur 3 invites (texte, code, JSON), température 0. Éliminé si la réponse diffère de
  llama.cpp seul ou si l'appel d'outil casse. Gagnant gardé par modèle + build (relancé après mise à jour du moteur),
  ajouté au lancement par `engine.argsFor` (jamais en mode sans échec). `settings.engine.speculative = false` coupe tout.
- **Atelier Linux** (`src/main/workshop.js`, Labs) : conteneur par projet via Podman puis Docker ; seul le dossier du
  projet est monté (`/work`) ; RAM = 1/4 de la machine (1 à 8 Go), CPU = moitié des cœurs ; ports 3000, 5173, 8000,
  8080 publiés sur 127.0.0.1 pour l'aperçu ; aucun jeton ni variable de Fabro à l'intérieur. Outil `workshop` dans
  Fabro Code.
- **Pastille d'arrêt** (`src/main/computer/stop-pill.js`).

## Vitesse (`web/core/speed.js`, `warm.js`, `autotune.js`, `arena.js`)

Rien n'est activé parce que « ça devrait aller plus vite » : chaque choix est mesuré sur le PC, puis gardé s'il gagne.

- **Accélérateurs** : les dépôts GGUF livrent souvent un petit fichier `mtp-…`, `dflash-…`, `eagle3-…` à côté du modèle.
  Fabro le propose (Réglages › Modèles › un modèle › Vitesse), le télécharge, et l'arène compare. Sous 150 Mo il vient avec
  l'installation. Un dépôt à part (gpt-oss-20b) est dans `ELSEWHERE`, vérifié à la main.
- **Arène** : elle n'était plus appelée depuis le passage à Tauri. Elle repart au repos (branché secteur, 2 min sans message)
  et s'arrête au premier message. Un accélérateur est écarté s'il se trompe dès le début d'au moins 2 réponses sur 3.
- **Modèles à experts** : `--n-cpu-moe N` garde sur la carte autant de couches d'experts que possible (avant : toutes en RAM).
  Le cache d'experts de llama.cpp (`--moe-cache-mib`) et `--n-cpu-ffn` (modèles denses trop gros) sont des candidats à mesurer.
- **Table laissée sur le disque** (`--lazy-mode on`) : Gemma 4 E2B/E4B et Qwen4 ont une grande table de mots (1,8 Go pour
  Fabro Chat, 10,7 Go pour Fabro Lion). Elle ne va jamais sur la carte ; sur un SSD elle reste sur le disque. Le planificateur
  la compte à part, donc plus de couches tiennent sur une petite carte (4 Go : 16 → 26 couches dans `perf-test`).
- **Premier mot** : le début du prompt est gardé sur disque (`<compte>/cache/debuts`, 8 fichiers, 1 Go au plus, jamais les
  messages) ; les notes ajoutées à un message restent à leur place, donc le tour suivant ne relit que la nouveauté ; la
  frappe charge le modèle et lit la conversation (`readAhead`, inactif sur batterie).
- `--mlock` est devenu `--load-mode mmap+mlock` fin 2026 : l'option « Verrouiller en mémoire » s'adapte à la build.

Mesures ici (4 cœurs Xeon 2,8 GHz, sans carte graphique, machine partagée : ordres de grandeur) :

| Mesure | Avant | Après |
|---|---|---|
| Fabro Chat (Gemma 4 E4B Q4), code, MTP | 6,6 jetons/s | 14,4 jetons/s |
| Fabro Chat, texte, MTP | 6,1 jetons/s | 7,6 jetons/s |
| Fabro Chat dans l'appli, moyenne texte, code et JSON, MTP | 6,7 jetons/s | 13,3 jetons/s |
| Fabro Chat, RAM occupée après 2 réponses | 7,3 Go | 5,5 Go |
| Gemma 3 1B, 2e message : jetons à relire | 488 | 75 |
| Gemma 3 1B, après redémarrage et frappe : jetons à lire | 488 | 14 |
| Interface, réponse de 6 000 mots : processeur | 16,0 s | 1,7 s |

Refaire : `node scripts/ui-perf.js`, `node scripts/warm-test.js <llama-server> <modèle.gguf>`.
Le partage carte / RAM n'a été vérifié que par le planificateur (`scripts/perf-test.js`) : pas de carte graphique ici.

Regardé et pas pris : BitNet (bitnet.cpp), rapide mais seulement avec des modèles entraînés pour.

## À vérifier sur le PC de Lulu

- Les options exactes de la build llama.cpp installée (l'arène les lit, mais rien n'a tourné sur un vrai modèle ici).
- MTP : seulement avec des GGUF qui ont les têtes MTP (ex. builds « MTP » d'unsloth). Pas de slots parallèles avec
  MTP (Fabro lance `-np 1`, donc OK).
- `wslc` (conteneurs WSL, WSL 2.9.3+) : seulement détecté. La syntaxe de la CLI est à confirmer avant de l'utiliser
  à la place de Podman/Docker.

## Pas fait (notes)

- **12 cas de `scripts/small-model-eval.js` par variante** : à lancer par Lulu contre un serveur démarré avec les
  options du gagnant (`--url`). L'arène intégrée ne fait que le contrôle rapide.
- **DFlash 2** : dans llama.cpp depuis fin 2026 (`--spec-type draft-dflash2`). Voir « Vitesse » ci-dessous.
- **Strata** (gros MoE réparti GPU + RAM + SSD) : 48 à 64 Go de RAM selon la version (32 pour Coder), ~100 Go de
  disque, GPU 12 Go recommandé. Pas d'audit de sécurité externe : ne pas l'activer par défaut. Lulu a une RTX 3060
  12 Go ; la RAM est à lire sur sa machine (`system.getSpecs().ramGB`) avant de proposer.
- **ik_llama.cpp** (CPU, MoE hybride), **MLX** (Mac Apple Silicon), **LiteRT-LM** (petits modèles, NPU) : candidats
  futurs ; chaque moteur doit exposer une API compatible OpenAI pour passer dans `arena.measure`.
- **Computer use en arrière-plan** : curseur dessiné (Cua Driver, MIT), écran virtuel (pilote à installer avec
  accord), session Windows séparée. Prototypes à faire ; un écran virtuel ne donne pas de seconde souris, et les jeux,
  apps à canevas et apps administrateur peuvent refuser les entrées en arrière-plan.
