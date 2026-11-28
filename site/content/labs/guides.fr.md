---
date: 2026-11-27
tags: Artefacts, Guides, Qualité
summary: Fabro donnait au modèle un kit de composants et de modèles. Toutes les pages se ressemblaient et cassaient dès que le contenu ne rentrait pas. On l’a remplacé par 68 guides de méthode, un choix de guide qui coûte moins de 900 tokens, et une vérification qui regarde le résultat comme un designer.
---
# Comment on a refait les guides pour que Fabro fasse de meilleurs artefacts

Un *artefact*, c’est ce que Fabro fabrique quand tu demandes une chose plutôt qu’une réponse : une page web, un CV, un compte rendu de TP, un diaporama, un logo. Cet article explique comment fonctionne le système derrière aujourd’hui, pourquoi on a jeté le premier, et ce qu’on a mesuré en chemin.

## Le point de départ : un kit

Les premières versions de Fabro avaient le **Fabro Kit** : une feuille de style pleine de composants tout faits (cartes, bandeaux, tableaux, frises), quelques thèmes et des modèles de pages. Le modèle n’avait qu’à écrire du HTML avec les bons noms de classes, et Fabro ajoutait le kit à l’affichage.

Sur le papier, c’était le choix prudent pour de petits modèles locaux. En pratique, trois problèmes :

1. **Tout se ressemblait.** Un site de boulangerie, un studio de jeux et un bulletin scolaire sortaient avec les mêmes cartes, les mêmes marges et la même couleur d’accent. On le remarquait au bout de deux ou trois artefacts.
2. **Les modèles cassaient sur du vrai contenu.** Un modèle prévu pour trois points cassait avec sept. Un CV en deux colonnes cassait avec un long intitulé de poste. Le modèle d’IA ne pouvait pas réparer : la mise en page n’était pas la sienne.
3. **Les petits modèles mélangeaient tout.** Ils inventaient des classes qui ressemblaient à celles du kit, mélangeaient deux thèmes, ou écrivaient la moitié de la page avec le kit et l’autre sans.

On a gardé le kit seulement pour les anciens artefacts (voir plus bas) et on est reparti d’une règle : **apprendre une méthode, jamais un modèle.**

## Un guide est une méthode, pas un design

Chaque guide est un fichier Markdown qui apprend à faire un type de pièce. Il a toujours les mêmes parties :

- **Décider d’abord** : les questions qu’un designer se pose avant de dessiner. Pour une page de présentation : qui arrive, d’où, en sachant quoi, et quelle est la seule chose qu’il doit faire ?
- **Construire** : les étapes dans l’ordre, avec la structure qui marche d’habitude et pourquoi.
- **Techniques** : les quelques points qui font la qualité de ce type de pièce (l’ordre de lecture d’un CV, une seule idée par diapo, la lecture à distance d’une affiche).
- **Erreurs** : ce qu’on a vu les modèles rater, en mots simples.
- **Vérification** : ce qu’il faut regarder avant de dire que c’est fini.

Ce qu’un guide ne contient jamais : des codes couleur, des noms de polices, des tailles en pixels, ou un bloc de CSS à recopier. Les exemples expliquent une décision (« l’accent vient du sujet : l’argile d’un atelier de poterie »), jamais une valeur à reprendre. La dernière question de chaque guide vient d’[unslop](https://github.com/heydamir/unslop) (Damir Sokolovsky, CC BY 4.0) : *ce design irait-il à un autre produit sans aucun changement ?* Si oui, il n’est pas encore pensé.

## La bibliothèque

Il y a **68 guides de pièces**, dans cinq dossiers :

| Dossier | Guides | Exemples |
|---|---|---|
| `web` | 12 | page de présentation, commerce local, portfolio, tableau de bord, site de documentation, page de jeu |
| `documents` | 33 | CV (classique et à colonne), lettre de motivation, compte rendu de TP, facture, menu, fiche de révision, newsletter, mode d’emploi |
| `slides` | 4 | exposé, pitch, cours, présentation de données |
| `svg` | 4 | logo, icône, illustration, schéma |
| `technique` | 15 | couleur tirée du sujet, polices système, mise en page adaptable, CSS d’impression, accessibilité, graphiques SVG, thème sombre |

En plus, **19 guides d’agent** apprennent des habitudes de travail plutôt que du design : vérifier avant de dire « fini », déboguer une commande qui échoue, chercher sur le web, gérer les longs documents, les bases de git.

Chaque fichier commence par un court en-tête :

```yaml
name: web/landing-page
title: Landing page
when: a one-page website that presents a product… and asks visitors to do one thing
keywords: landing page, page d accueil, site vitrine, startup, mobile app, …
```

Les mots-clés sont en français et en anglais, parce qu’on demande dans les deux langues.

## Choisir le bon guide sans outils

En mode discussion, le modèle n’a pas d’outils : il ne peut pas demander un guide. Fabro en choisit donc un ou deux lui-même, avant que le modèle réponde, et les ajoute au prompt. Le choix est volontairement simple et rapide (quelques millisecondes, sans modèle) :

1. **Quel support ?** Des expressions régulières en français et en anglais reconnaissent le web (`site`, `landing`, `appli`…), les documents (`pdf`, `A4`, `fiche`, `CV`…), les diapos (`diapo`, `deck`, `soutenance`…) et les dessins (`logo`, `schéma`, `icône`…).
2. **Est-ce une demande de fabrication ?** Un verbe comme *fais*, *crée*, *rédige*, *design*, ou un groupe nominal court (« un CV pour une infirmière ») compte. Une question (« comment centrer une div ? ») non : elle reçoit une réponse, pas un guide.
3. **Noter chaque guide.** Un mot-clé exact vaut 3 points, un mot-clé de plusieurs mots 4, une forme proche 2. Un guide du même support gagne 3 points, d’un autre support en perd 2, et les guides de technique perdent 2 pour que le guide de la *pièce* passe en premier.
4. **Décider.** Sous un seuil, Fabro prend le guide par défaut du support (page de présentation pour « un site », rapport pour « un PDF ») ou rien du tout.

Le guide est ensuite ajusté à un **budget d’environ 900 tokens**. Il est coupé sur des lignes entières, donc jamais au milieu d’une phrase. Un second guide n’est ajouté que s’il a au moins 60 % du score du premier et qu’il tient encore. Deux lignes rappellent au modèle le format d’artefact.

Pourquoi si petit ? Les modèles locaux tournent souvent avec 8 000 à 32 000 tokens de contexte. Un guide qui en prend un tiers ne laisse pas de place au contenu de l’utilisateur.

## En mode agent : les guides deviennent des outils

Quand Fabro travaille en agent, le modèle demande ce dont il a besoin :

- `design_guide` renvoie le guide complet pour « site de restaurant » ou « compte rendu de TP », les guides liés et la liste des **chapitres de méthode** (palette, polices, bibliothèques…) à lire ensuite.
- `find_library` renvoyait une courte liste écrite à la main. Il **cherche maintenant en direct sur npm**, avec deux formulations du besoin, et donne pour chaque candidate sa version, la date de sa dernière sortie et son score, pour que le modèle en compare au moins trois avant de choisir. La liste écrite à la main reste, mais seulement en secours. Les versions sont toujours fixées.
- `find_images` trouve de vraies photos sous licence libre, avec le crédit à afficher.

## Le runtime ajoute la plomberie, jamais le design

Quand Fabro affiche, vérifie ou imprime une page, il ajoute seulement ce qu’il faut pour qu’elle marche : jeu de caractères et viewport, `box-sizing`, images qui ne débordent jamais de leur boîte, page A4 par défaut pour les documents, pages de 1280×720 pour les diapos, images enregistrées par Fabro intégrées au fichier pour qu’il marche partout, et crédits photo à la fin si la page ne les montre pas.

Chaque règle a une spécificité nulle ou ne s’applique qu’à la visionneuse. **Le CSS de la page gagne toujours.**

## Regarder le résultat

Les guides rendent les bonnes pages plus probables. La vérification rend les pages cassées rares. Après chaque artefact, Fabro l’affiche dans un navigateur caché, en largeur ordinateur et en largeur téléphone, et lance un script qui cherche ce qu’un designer refuserait :

- la page défile sur le côté à une certaine largeur ;
- une diapo ou une feuille A4 a plus de contenu qu’elle ne peut en contenir ;
- un texte est coupé par sa boîte, ou deux textes se chevauchent ;
- le contraste du texte courant est sous 4,5:1 ;
- des images ne se chargent pas ;
- des textes provisoires sont restés (*lorem ipsum*, *TODO*, *[ton nom]*) ;
- il n’y a aucun style, ou du texte reste invisible parce qu’il attend une animation au défilement ;
- une page est vide.

Ce sont des **erreurs** : c’est visiblement cassé. Le reste, ce sont des **avertissements** : à regarder, mais pas une raison de renvoyer le modèle.

En mode discussion, quand il y a des erreurs, Fabro renvoie le modèle une ou deux fois avec un message court : ce qui est cassé, où, et la réparation habituelle. Si le modèle voit les images, la capture part avec. Le message ne propose jamais de design, seulement la réparation.

## Les anciens artefacts marchent toujours

Des milliers d’artefacts ont été faits avec le kit. Chaque version enregistrée depuis la v0.2 porte un indicateur `plain`. Les versions sans cet indicateur sont reconnues à leur balisage et reçoivent toujours le kit, exactement comme avant. Personne n’a vu son ancien CV changer du jour au lendemain.

## Comment on le teste

`scripts/guides-test.js` vérifie l’en-tête de chaque guide, les budgets de tokens, l’analyseur, le marquage des anciennes versions et le runtime. Il rejoue aussi **24 vraies demandes en français et en anglais** et vérifie quel guide chacune reçoit. Par exemple, « fiche de révision sur les ondes » doit recevoir la fiche de révision, et « how do I make a div scroll? » aucun.

## Ce qu’on en retient

- **Les méthodes voyagent, les modèles non.** Le même guide donne deux sites différents à une boulangerie et à un studio de jeux, parce que les décisions partent du sujet.
- **Pour les petits modèles, vérifier compte plus qu’expliquer.** Un modèle de 4B suit un guide de loin, mais corrige très bien une erreur précise.
- **Le choix par mots-clés a des limites.** Une demande inhabituelle reçoit parfois le guide par défaut. En mode agent, le modèle peut en demander un autre ; en discussion, non. C’est la prochaine chose à améliorer.

Les guides sont dans `src/main/guides/builtin/`, le choix dans `src/main/kit/guide.js` et la vérification dans `src/main/kit/qa-page.js`. Les pull requests sont bienvenues.
