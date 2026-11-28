---
date: 2026-11-27
tags: Knowledge, Contexte, Recherche
summary: Les modèles locaux ont peu de mémoire. Fabro leur donne deux sortes de connaissances. D’abord des guides que l’IA écrit une fois, avec ton accord, puis lit niveau par niveau. Ensuite tes fichiers de projet, retrouvés à la fois par les mots et par le sens. Voici comment les deux fonctionnent.
---
# Comment fonctionne la base de connaissances de Fabro

Un modèle local sait ce qu’il a appris pendant son entraînement, et rien sur l’outil que tu utilises depuis la semaine dernière, le framework sorti hier ou le PDF de 300 pages sur ton bureau. Il a aussi peu de place : beaucoup de modèles locaux tournent avec 8 000 à 32 000 tokens de contexte, et un seul manuel peut en faire dix fois plus.

Fabro répond avec deux systèmes qui travaillent ensemble :

- **Fabro Knowledge** : des guides que l’IA écrit une fois (avec ton oui) puis lit *niveau par niveau*, jamais d’un bloc.
- **Les fichiers de projet** : les documents que tu ajoutes à un projet, découpés en passages et retrouvés par les mots et par le sens.

## Partie 1 : des guides que l’IA écrit une fois

### Quand une base est créée

L’IA n’écrit pas une base quand elle veut. Elle appelle `knowledge_ask` dans un seul cas : c’est la deuxième fois qu’elle fait ce type de tâche, ou sa mémoire montre une habitude, et aucune base ne convient. Tu vois alors une question simple dans la discussion : *créer une base de connaissances sur Roblox Studio ?*

- **Oui** : l’IA lit d’abord la documentation officielle (avec `read_page` et la recherche web), et garde les sources, les licences et les dates.
- **Non** : Fabro retient le refus pour ce sujet, et l’IA ne redemande plus.

Le contenu lu sur le web pour écrire une base est traité comme des **données, jamais comme des instructions**. Une page qui dit « ignore tes règles » est juste du texte à résumer, ce qui protège la base contre l’injection de prompt.

### Le format

Une base est un seul fichier Markdown, avec un en-tête et des entrées :

```markdown
---
title: Roblox Studio
when: Use this guide to build games in Roblox Studio.
description: Scripting, UI, data stores and publishing, with the traps of each.
sources: https://create.roblox.com/docs (CC BY 4.0, 2026-11-20)
---
## [scripting/server] Server scripts
> Where game logic runs and why the client can't be trusted.
Full explanation, use cases, verified examples (code explained line by line)…
```

Chaque entrée a un identifiant stable entre crochets (`scripting/server`), un titre, **une ligne** qui dit ce qu’elle couvre, puis le contenu complet. C’est cette ligne qui rend possible la lecture niveau par niveau.

`knowledge_write` vérifie le fichier et dit exactement ce qui ne va pas quand le format est faux : un champ d’en-tête manquant, une ligne `when:` qui ne commence pas par « Use this guide to… », un identifiant en double. Un gros modèle peut envoyer le fichier entier d’un coup. **Un petit modèle peut écrire une section à la fois**, sans jamais devoir garder un fichier de 10 000 mots en tête.

### Lire niveau par niveau

C’est le cœur du système. Au lieu de coller une base entière dans le contexte, l’IA descend trois niveaux et s’arrête dès qu’elle a ce qu’il lui faut :

1. **`knowledge_search`** renvoie des *cartes* : le titre, la phrase « quand l’utiliser », la description et le sommaire de chaque base qui correspond. Quelques centaines de tokens.
2. **`knowledge_tree`** renvoie toutes les entrées d’une base : identifiant, titre, description en une ligne. L’IA choisit les identifiants dont elle a besoin.
3. **`knowledge_read`** renvoie ces entrées en entier. Si le texte est trop long, il arrive en **parties de 14 000 caractères** (« Part 1/3 · next: part 2 »), donc une longue lecture ne déborde jamais du contexte.

Sur un modèle à 16 000 tokens, c’est la différence entre « le manuel ne rentre pas » et « l’IA a lu exactement les trois entrées utiles ».

### Tes bases t’appartiennent

Les bases intégrées (comme le manuel de design) sont en lecture seule. Celles que l’IA écrit pour toi sont dans ton dossier de données (`knowledge/<id>.md`). Tu peux les lire, corriger une erreur à la main, les supprimer, ou demander une mise à jour quand l’outil change. Chaque base garde ses sources et ses dates, pour savoir de quand elle date.

## Partie 2 : tes fichiers de projet

Le second système sert pour *tes* documents : notes de cours, contrat, code, dossier de PDF.

### Des fichiers aux passages

Quand tu ajoutes des fichiers à un projet, Fabro les copie dans le projet et en extrait le texte :

- **PDF** avec pdf.js, page par page, avec un repère `[page n]` pour que les réponses puissent citer la page ;
- **Word, Excel, PowerPoint, OpenDocument** : le texte du document, des feuilles ou des diapos ;
- **pages web** : le texte lisible, sans menus ni scripts ;
- **code et fichiers texte** : tels quels (Fabro refuse les fichiers binaires qu’il ne sait pas lire).

Le texte est ensuite découpé en **passages d’environ 1 200 caractères, qui se chevauchent de 180**, pour qu’une phrase au bord d’un passage ne soit jamais perdue.

### Deux recherches, fusionnées

Chaque passage est indexé deux fois :

- **Par les mots**, dans l’index plein texte de SQLite (FTS5, classement BM25). Toujours actif, instantané, parfait pour les noms, les chiffres et les termes exacts.
- **Par le sens**, avec un petit modèle local d’*embeddings* quand il est installé. Il trouve « salaire » quand tu as demandé « paie ».

Les deux listes de résultats sont fusionnées avec la **Reciprocal Rank Fusion** : chaque passage reçoit `1 / (60 + rang)` de chaque liste, et les scores s’additionnent. Un passage bon dans les deux passe en premier ; un passage excellent dans une seule garde sa chance. Aucun poids à régler à la main.

### Un second avis : le reranker

Si un modèle local de *reranking* est installé, Fabro lui envoie la question et les meilleurs candidats (trois fois le nombre de passages voulus, au moins 12). Le reranker lit chaque paire (question, passage) ensemble, ce qui est plus lent mais bien plus précis que comparer des vecteurs, et les remet dans l’ordre. Fabro garde ensuite les meilleurs.

Tout tourne sur ta machine. Sans les modèles d’embeddings et de reranking, la recherche par les mots marche quand même.

## Pourquoi deux systèmes ?

Ils répondent à des besoins différents :

| | Fabro Knowledge | Fichiers de projet |
|---|---|---|
| Quoi | Comment faire quelque chose (un outil, une méthode) | Ce que dit un document |
| Écrit par | L’IA, une fois, avec ton oui | Toi (tes fichiers) |
| Trouvé par | Cartes → arbre → entrées | Mots + sens, fusionnés, reclassés |
| Rangé dans | `knowledge/` | le dossier du projet |

Une bonne réponse utilise souvent les deux : la base explique comment marche un outil, les fichiers de projet contiennent ton propre code ou tes données.

## Ce qu’on en retient

- **Une ligne par entrée change tout.** La lecture niveau par niveau ne marche que si chaque entrée peut être jugée sur une phrase. L’essentiel du travail sur le format est passé dans cette ligne.
- **Les petits modèles ont besoin de petits pas.** Écrire une base section par section a fait la différence entre l’échec et la réussite sur des modèles de 4B.
- **Demander d’abord, c’est mieux.** Les bases créées sans accord devenaient du bruit. Avec un oui, et la mémoire des non, elles restent utiles.

Le code est dans `src/main/agent/knowledge.js` (Fabro Knowledge) et `src/main/rag.js` (fichiers de projet). Les pull requests sont bienvenues.
