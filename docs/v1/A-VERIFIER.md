# À vérifier chez Lulu

## 0.3.0
- Windows 11 + RTX 3060 : la 0.1.66 voit la mise à jour et installe la 0.3 (barre de chargement), sans perdre les données.
- Migration : conversations, comptes, réglages, artefacts présents après le passage.
- Moteur CUDA : Fabro Chat 1.1 s'installe et répond, la carte graphique est utilisée.
- RAM de l'appli < 150 Mo hors modèle, démarrage < 1 s (WebView2).
- Mac : la 0.1.66 ne se met pas à jour seule ; télécharger la 0.3 à la main une fois.

## 0.3.1
- Premier lancement : le réglage (~20 s) s'affiche, propose un modèle cohérent avec la 3060 (Chat 1.1, Guépard en option).
- Ollama / LM Studio : un modèle déjà présent apparaît dans le menu des modèles (« Sur ton ordinateur ») et répond.
- Réglages › Mes modèles : recherche Hugging Face, installation d'un modèle « non testé ».
- Anciens artefacts du Kit (avant 0.2) : ils s'ouvrent avec le même rendu qu'avant.
- La mise à jour 0.3.0 → 0.3.1 arrive seule (bandeau « Redémarrer »).

## 0.4.0
- Agent Basic avec Fabro Chat 1.1 sur la 3060 : plan, recherche, pages lues, relecture, réponse sourcée en 1 à 3 min.
- Agent Ultra : progression visible, Interrompre, fermer la fenêtre puis notification à la fin, Reprendre après un arrêt.
- Chaton refuse le mode Agent proprement (message + « Passer à Fabro Chat 1.1 »).
- Mode Chat : une recherche web quand la question parle d'actualité, de prix, de météo…, avec les sources.
- Mon Fabro : souvenirs classés (Profil, Préférences, Projets, Personnes, Connaissances), ajout / modification / oubli.
- Avancé › Mode Debug : bouton sous chaque réponse (prompt, appels de la boucle, tokens/s).
- Menu « … » d'un chat › Exporter : rapport HTML + JSON anonymisés dans Documents/Fabro/Exports.
- Bandeau d'avis après un « − » : l'envoi échoue tant que le Worker n'est pas déployé (l'avis est gardé en local).

## 0.5.0 « Harness »

- Accueil : ligne d'état (modèle prêt, vitesse, tâches, souvenirs), Reprendre / Planifié, cartes « Démarrer avec ».
- Réglages en 5 groupes. Barre de chat : arrondi, éléments affichés, modèles du menu et leur ordre ; la barre change tout de suite.
- Modèles › Régler : température, instructions, contexte ; « Voir plus » : couches GPU, threads, batch, cache KV, flash attention, experts MoE, mlock, arguments llama-server. Vérifier sur la 3060 que Guépard démarre avec des valeurs forcées.
- Serveur API (port 11435, clé obligatoire) : `curl` de la page avec la clé, puis un client OpenAI (Python ou autre). Tester aussi un modèle LM Studio / Ollama coché dans « Modèles servis ».
- Tâches automatiques : créer une tâche à 2 min d'ici en mode Chat, laisser Fabro ouvert, vérifier la notification et le chat créé.
- Extensions : importer un SKILL.md (puis écrire /nom-du-skill dans un chat), un thème .json, un mcp.json de Claude Desktop ; « Tester » un serveur MCP (npx doit être installé), puis une demande en Agent Basic qui l'utilise.
- Artefacts : importer une page HTML qui appelle `fabro.ai.chat("…")`, accepter la demande d'accès, voir la réponse.

## 0.5.1

- Indicateur pixelisé autour de l'icône du modèle : se remplit pendant le chargement, deux pixels tournent pendant la réflexion / recherche, une traînée tourne pendant l'écriture (plus vite si le modèle écrit vite) avec les tok/s en direct.
- Liens des réponses : s'ouvrent dans une fenêtre Fabro avec une barre (Réduire, Ouvrir dans mon navigateur, Fermer). Ctrl + clic : ton navigateur. Réglage dans Apparence › Liens. Vérifier les 3 boutons sous WebView2.

## 0.6.0

- Pièces jointes : bouton +, glisser-déposer, coller. Un PDF, un Word, un Excel, puis une question dessus. Un PDF scanné (images) doit dire qu'il n'y a pas de texte.
- Dictée : bouton micro, autoriser le micro (WebView2), parler, recliquer. Premier essai : téléchargement du modèle (~80 Mo). Pas testable ici (pas de micro, mémoire trop juste pour Whisper).
- SearXNG : Réglages › Agent › SearXNG local passe à « En marche » tout seul ~15 s après le lancement (première fois : Python embarqué ~250 Mo). Puis une question d'actualité en Agent Basic : la recherche indique « searxng » dans Debug.
- Moteurs (Réglages › Modèles) : Ollama installé → interrupteur, ses modèles dans le menu. Strata (bêta) : Installer, « Taille ? », puis Télécharger et lancer un modèle Qwen4 Compact (gros téléchargement), et un chat avec.
- Agent Ultra : une question qui compare deux choses (ex. deux villes) : le carnet doit montrer des « Sous-agent : … ».
- Règles apprises : dire « plus court stp » après une réponse : une proposition « Retenir pour la suite » apparaît, Garder → Mon Fabro › Préférences.
- Projets : créer un projet, des consignes, « Nouveau chat ici », puis le résumé du projet après le chat. Ranger un chat existant via « … ».
- Mon compte : ajouter / changer / retirer le mot de passe, puis verrouiller et rouvrir.

## 0.7.0

- Réglages › Emplacements : « Ajouter un dossier » ouvre le sélecteur Windows ; un modèle se déplace vers un autre disque (barre de %) et se relance après.
- Environnements déplacés (voir plus de paramètres › Changer) : SearXNG et Strata redémarrent depuis le nouveau dossier.
- Dossiers contrôlés : en mode Agent, « liste les fichiers de mon dossier X » puis « écris un résumé dans X/resume.md » (avec Modification cochée).
- Connecteurs : agenda Google (adresse iCal secrète), un flux RSS, GitHub avec jeton.
- Compte Fabro : créer un compte, publier un artefact, ouvrir le lien sur ton téléphone, retirer le lien, supprimer le compte.
- Partager une conversation (menu … du chat) : les chemins de ton disque ne doivent pas apparaître sur la page.
- Mod : importer un mod qui ajoute un panneau et une commande /, puis le publier et l'importer par le lien.
- Artefacts MyCahier avec Fabro Chat 1.1 : « fais une présentation sur … », « un tableau des … », « une fiche de révision ».
- Accueil du premier lancement : sur une installation propre (ou après avoir supprimé le dossier Fabro de test).
- Fabro Lion sur Strata : Réglages › Modèles › Fabro Lion › Moteur : Strata (bêta), puis un chat.

## 0.8.0 « Moteurs »

- Téléchargement d'un modèle (Fabro ou Hugging Face) : la fenêtre « Où ranger ce modèle ? » s'ouvre, « Autre dossier… » ajoute un dossier, « Ne plus demander » se réactive dans Système › Emplacements.
- Modèles › Moteurs › ik_llama.cpp › Installer : la build CUDA (CUDA 12.4 + cudart de llama.cpp) doit démarrer sur la 3060. Si la release « engines » n'existe pas encore, l'installation dit « Liste des moteurs introuvable » : la CI la construit (2 à 4 h pour CUDA).
- Régler un gros MoE (Lion ou Guépard) › Moteur ik_llama.cpp : comparer les tok/s avec llama.cpp. Gains attendus surtout quand le modèle ne tient pas en entier dans les 12 Go.
- Turbo : Régler › Turbo propose un petit modèle compatible (même vocabulaire, 2 fois plus petit). Exemple : Qwen3 8B + Qwen3 0.6B. Vérifier les tok/s.
- ExLlamaV3 : Installer (environ 5 Go, PyTorch CUDA), puis chercher « Qwen3 8B », choisir 4.0bpw, Télécharger, et l'utiliser depuis le menu des modèles. Premier chargement lent (compilation des noyaux).
- Emplacements : déplacer ik_llama.cpp, ExLlamaV3 et Strata (programme et modèles) avec « Changer ».
- Actions au survol d'un message : Copier / Modifier (message envoyé), Copier / Régénérer / + / − (réponse).

## 0.9.0

- Nouveau style : fond gris froid, feuille blanche, la couleur suit le modèle choisi (Chaton orange, Chat bleu, Guépard ocre, Lion brun). Polices Bricolage Grotesque (titres) et Instrument Sans. Vérifier le rendu sous Windows (polices, netteté) en clair et en sombre.
- Panneau de droite (bouton « couches » en haut à droite) : onglets Aperçu et Navigateur. Un lien d'une réponse s'ouvre dedans ; un artefact aussi. Redimensionner par le bord gauche, ⤢ pour agrandir.
- Navigateur de l'IA : en mode Agent, demander « va sur un site et cherche X dans son moteur de recherche ». La page doit s'afficher en direct dans le panneau. Vérifier sous WebView2 que la page se cache bien quand un menu s'ouvre par-dessus.
- Réglages › Serveurs MCP › Catalogue : « Se connecter » sur Notion ou Linear ouvre ton navigateur, tu te connectes, la page dit « C'est fait », la carte passe à « Connecté ». Puis en mode Agent : « liste mes pages Notion ».
- Réglages : passer vite d'une page à l'autre, ouvrir « Voir plus », changer des valeurs. Rien ne doit sauter ni rester vide ; une erreur affiche « Réessayer ».

## Prochaine version, mise à jour 1 : interface en verre
- Windows 11 + RTX 3060 : la barre de chat, les menus et les boutons du haut courbent ce qui passe dessous (Réglages › Apparence › Effet de verre dit « Liquid Glass »).
- Faire défiler une longue conversation pendant que Fabro répond : ça reste fluide (le verre s'allège tout seul pendant la réponse).
- Ctrl K : ouvrir un chat, un réglage, faire un calcul, poser une question. Ctrl B : masquer la barre.
- Clic droit sur un chat : épingler, renommer sur place, supprimer puis « Annuler ».
- Taper un message dans un chat, aller dans un autre, revenir : le brouillon est là.
- Réglages : la recherche trouve une ligne et y va.
- Apparence › Boutons de la fenêtre › À gauche, façon Mac.
- Sur un PC sans vraie carte graphique : l'effet est coupé tout seul.

## Prochaine version, mise à jour 2 : vitesse
- Réglages › Modèles › Fabro Chat › Vitesse : ajouter l'accélérateur (99 Mo), attendre la mesure, lire le gain.
- Fabro Lion (Qwen4 35B, à experts) sur la RTX 3060 : la carte est remplie sans déborder, la RAM baisse, les mots arrivent plus vite.
- Deuxième message d'une conversation : le premier mot arrive presque tout de suite.
- Fermer Fabro, le rouvrir, taper quelques lettres, attendre 3 s, envoyer : réponse rapide.
- Sur batterie : Fabro ne charge rien pendant la frappe.
