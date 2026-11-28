# Cartes et lieux

Fabro affiche des lieux et des itinéraires sur une carte interactive, dans la discussion, sur l’app de bureau comme dans Fabro Anywhere. Sans clé API, sans compte.

## Demander
- « Montre-moi les musées près du Vieux-Port à Marseille. »
- « Itinéraire de chez moi à la gare à vélo. »
- « Combien de temps à pied de Bellecour à Fourvière ? »
- « Enregistre ce café dans mes favoris. »

La carte apparaît au-dessus de la réponse. Les itinéraires montrent la distance, la durée et les principales étapes. Les durées sont des estimations, sans le trafic en direct.

## Plein écran et marquer des lieux
**Plein écran** sur une carte ouvre une grande vue où tu peux :
- cliquer n’importe où pour **marquer un lieu** : lui donner un nom, une note et un type (favori, maison, travail) ;
- chercher une adresse ;
- voir **Mes lieux** et aller à l’un d’eux.

Le **+** à côté d’un lieu de la liste l’enregistre d’un geste.

## Mes lieux
Les lieux enregistrés servent quand tu dis « maison », « travail » ou le nom d’un favori. Ouvre-les dans Réglages → Mes lieux pour les renommer ou les supprimer.

Sur le téléphone, les lieux sont gardés par profil. Quand Fabro Anywhere est relié à ton PC, l’IA utilise les lieux du PC (les deux listes ne sont pas encore synchronisées).

## Ta position
Fabro n’utilise ta position que si tu l’autorises.
- **Bureau** : Réglages → Général → Position : *Demander*, *Toujours* ou *Jamais*. Fabro essaie la localisation du système, puis celle de Windows, puis une position approximative tirée de ta connexion (la ville), et le dit quand c’est approximatif.
- **Téléphone** : c’est le navigateur qui demande la permission.

Ta position n’est jamais envoyée à UFStudios. Elle va seulement aux services de cartes, pour chercher autour de toi ou tracer un itinéraire.

## Les services derrière
MapLibre dessine la carte, OpenFreeMap fournit les tuiles (données OpenStreetMap), Photon trouve les lieux et OSRM de FOSSGIS calcule les itinéraires. Ce sont des services publics gratuits : Fabro les utilise avec modération.
