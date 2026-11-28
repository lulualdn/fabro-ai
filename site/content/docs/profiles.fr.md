# Profils et confidentialité

## Profils
Jusqu’à **4 profils par appareil**, dans l’app de bureau et dans Fabro Anywhere. Chaque profil a ses discussions, sa mémoire, ses réglages, ses clés et ses lieux. Pratique pour un ordinateur familial, ou pour séparer le travail et le perso.

- **Bureau** : clique sur ton nom en bas de la barre latérale pour changer, ajouter ou modifier un profil. Le sélecteur de profil s’ouvre aussi au démarrage quand il y en a plusieurs.
- **Fabro Anywhere** : Réglages → Profils.

### Avec ou sans mot de passe
Un profil peut avoir un mot de passe, ou non.
- Dans **Fabro Anywhere**, le mot de passe chiffre les données du profil dans le navigateur (AES-GCM, avec une clé dérivée du mot de passe par PBKDF2, 310 000 tours). Sans le mot de passe, les données sont illisibles, même pour quelqu’un qui accède au stockage du navigateur. Pas de récupération : un mot de passe oublié, c’est un profil perdu.
- Sur le **bureau**, le mot de passe empêche les autres d’ouvrir le profil dans l’app.

## Ce qui reste sur ton ordinateur
Tout, par défaut : discussions, mémoire, fichiers, modèles, bases de connaissances, lieux enregistrés. Fabro n’a pas de compte ni de serveur qui garde tes discussions.

## Ce qui peut en sortir, et quand
| Quand | Ce qui sort | Où ça va |
| --- | --- | --- |
| Tu utilises un modèle en ligne | les messages de cette discussion | le fournisseur choisi |
| Tu utilises Fabro Cloud (Anywhere) | les messages de cette discussion | les fournisseurs de modèles ouverts derrière Fabro Cloud |
| Recherche web | les mots cherchés | ton moteur (SearXNG sur ton PC, ou DuckDuckGo en attendant) |
| Cartes | lieux cherchés, points d’itinéraire | Photon, OSRM, OpenFreeMap |
| Téléphone relié au PC | des messages scellés | des relais publics qui ne voient que du chiffré, puis une connexion directe |
| Lien de partage | la discussion ou l’artefact partagé | le stockage de partage de Fabro, jusqu’à ce que tu supprimes le lien |
| Recherche de mise à jour | le numéro de version | GitHub |

## Recherche web
Fabro installe son propre moteur de recherche, **SearXNG**, en arrière-plan à la première recherche, et utilise DuckDuckGo en attendant. Tu peux choisir les moteurs, le filtre adulte, ou indiquer ta propre instance dans Réglages → Recherche web.

## Tout supprimer
Supprime une discussion depuis son menu, un profil depuis les réglages des profils, ou désinstalle Fabro et supprime son dossier de données. Détails dans l’[Aide](help.html).
