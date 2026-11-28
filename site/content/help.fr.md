# Bien démarrer
## De quoi ai-je besoin pour faire tourner Fabro ?
Un ordinateur sous Windows 10/11, macOS ou Linux. Une carte graphique avec 6 Go de mémoire vidéo ou plus le rend rapide (une RTX 3060 suffit largement), mais il tourne aussi sur le processeur avec de petits modèles. Vérifie le tien sur [Mon PC peut-il le faire tourner ?](can-i-run.html).

## Fabro est-il gratuit ?
Oui. Pas de compte, pas d’abonnement. Les modèles tournent sur ton ordinateur. Les fournisseurs en ligne (OpenAI, Anthropic…) sont facultatifs et facturés par eux si tu ajoutes ta propre clé.

## Comment l’installer ?
Télécharge l’installateur depuis la [page d’accueil](index.html#download) et ouvre-le. Fabro mesure ton ordinateur et propose un modèle. Son téléchargement démarre tout seul.

## Quel modèle choisir ?
Celui que Fabro propose : il est choisi pour ta machine. Tu peux le changer à tout moment dans Réglages → Modèles, voir [Modèles et moteurs](docs-models.html).

## Puis-je l’utiliser sans Internet ?
Oui, une fois le modèle téléchargé. Seuls la recherche web, les cartes et les modèles en ligne demandent une connexion.

# Utiliser Fabro
## Comment demander une page web, un CV ou des diapos ?
Dis ce que c’est et pour qui : « mon CV pour un poste d’infirmière, une page A4 ». Fabro fait un artefact à côté de la discussion. Demande les changements avec des mots simples. Voir [Artefacts](docs-artifacts.html).

## Comment faire travailler Fabro sur mes fichiers ?
Dépose des fichiers dans la discussion, ou crée un projet et ajoute-les dedans : Fabro les fouille et cite la page. Pour le laisser travailler dans un dossier, utilise Fabro Code. Voir [Projets](docs-projects.html).

## Pourquoi Fabro demande-t-il avant certaines actions ?
Lire et chercher ne demandent rien. Écrire un fichier, lancer une commande ou agir sur l’écran demandent d’abord, sauf si tu choisis « Toujours ». Publier, supprimer et payer demandent toujours.

## Comment arrêter Fabro quand il contrôle mon écran ?
Clique sur la pastille en haut de l’écran, ou appuie sur Ctrl+Alt+Échap, ou passe par l’icône de la barre des tâches.

## Comment avoir un itinéraire ou une carte ?
Demande : « itinéraire de chez moi à la gare à vélo ». Enregistre d’abord « maison » dans Réglages → Mes lieux, ou marque-la sur une carte. Voir [Cartes](docs-maps.html).

# Vitesse et qualité
## Les réponses sont lentes
- Réglages → Modèles → **Mesurer à nouveau** : Fabro choisit le moteur le plus rapide pour ta machine.
- Ferme les jeux ou applis qui utilisent la carte graphique.
- Utilise un modèle plus petit au quotidien, et « Demander au gros modèle » au besoin.

## La réponse est fausse ou trop courte
Redemande avec plus de contexte, ou utilise « Demander au gros modèle ». Les petits modèles sont bons sur des tâches claires, moins sur des demandes vagues.

## Une page faite par Fabro a l’air cassée
Dis ce qui ne va pas (« le titre est coupé sur téléphone »). Fabro vérifie ses pages lui-même, mais il peut rater des choses.

# Fabro Anywhere
## C’est quoi, Fabro Anywhere ?
Fabro dans un navigateur, sur n’importe quel téléphone ou ordinateur : [l’ouvrir](app/). Il marche seul avec Fabro Cloud (gratuit), avec tes clés API, ou relié à ton PC.

## Fabro Anywhere ne trouve pas mon PC
- Fabro doit être ouvert sur le PC, avec Fabro Anywhere activé.
- Certains réseaux (travail, école) bloquent les relais. Essaie en données mobiles.
- En dernier recours, oublie le PC dans Fabro Anywhere et relie-le à nouveau.

## « Fabro Cloud est occupé »
Les modèles gratuits sont partagés. Attends une minute, choisis un autre modèle en haut à droite, ou ajoute ta propre clé.

## Le micro ne marche pas
Autorise le micro pour ce site dans les réglages du navigateur, puis recharge la page.

# Comptes, profils et confidentialité
## Fabro envoie-t-il mes discussions quelque part ?
Non. Tout reste sur ton ordinateur, sauf si tu utilises un modèle en ligne ou Fabro Cloud pour cette discussion. Détails dans [Profils et confidentialité](docs-profiles.html).

## Comment marchent les profils ?
Jusqu’à 4 par appareil, chacun avec ses discussions et ses réglages, avec ou sans mot de passe. Clique sur ton nom en bas de la barre latérale.

## J’ai oublié le mot de passe d’un profil dans Fabro Anywhere
Les données sont chiffrées avec ce mot de passe, elles ne peuvent pas être récupérées. Supprime le profil et crées-en un nouveau.

## Ma clé API est refusée
Vérifie le nom du modèle : chaque fournisseur a les siens. Une fois la clé tapée, la liste des modèles du fournisseur apparaît dans le champ « Modèle ».

# Mises à jour et problèmes
## Comment marchent les mises à jour ?
Fabro cherche les mises à jour au démarrage et les installe en une barre, après avoir vérifié le fichier. Tes discussions et réglages sont gardés.

## Une mise à jour a échoué
Rien n’est perdu : ta version précédente est intacte. Clique sur **Réessayer**. Si ça échoue encore, télécharge l’installateur depuis la [page d’accueil](index.html#download) et lance-le.

## Fabro ne démarre pas
Relance-le une fois. S’il plante encore au démarrage, il démarre sans mods la fois suivante. Si ça ne suffit pas, réinstalle par-dessus : tes réglages et discussions sont gardés.

## Désinstaller
Windows : Paramètres → Applications → Fabro. macOS : glisse Fabro dans la Corbeille. Tes données restent dans le dossier Fabro de ton profil ; supprime-le si tu veux tout effacer.
