# Modèles et moteurs

Fabro fait tourner des modèles ouverts sur ton ordinateur avec **llama.cpp**, le moteur de la plupart des apps d’IA locale. Tu peux aussi ajouter des fournisseurs en ligne quand tu veux un plus gros modèle.

## Choisir un modèle
Au premier lancement, Fabro mesure ton ordinateur (carte graphique, mémoire vidéo, RAM) et propose un modèle adapté. Tu peux le changer à tout moment dans **Réglages → Modèles**.

| Ta machine | Ce qui tourne bien |
| --- | --- |
| 4 à 6 Go de mémoire vidéo | petits modèles (3–4B) : réponses rapides, tâches simples |
| 8 à 12 Go (ex. RTX 3060) | modèles de 7 à 14B : travail courant, documents, code |
| 16 Go et plus | modèles de 20 à 30B : longues tâches, code difficile |
| Pas de carte graphique | petits modèles sur le processeur, plus lents |

Pas sûr ? La page [Mon PC peut-il le faire tourner ?](can-i-run.html) répond avant tout téléchargement.

## Vitesse
- **Mesurer à nouveau** (Réglages → Modèles) essaie les versions du moteur pour ta machine (CUDA, Vulkan, Metal ou processeur) et garde la plus rapide.
- **Moteurs** (page Modèles et moteurs) : en plus de llama.cpp, Fabro peut faire tourner ik_llama.cpp (ta propre version), MLX (Mac Apple Silicon), LiteRT-LM (petits modèles Gemma, aussi sur NPU) et Strata (très gros modèles MoE répartis entre carte graphique, RAM et SSD, 32 Go de RAM ou plus).
- L’**arène** les essaie sur ta machine pour chaque modèle : llama.cpp seul et avec MTP, n-gram ou DFlash, puis chaque moteur installé. Elle mesure la vitesse, le premier mot et la lecture d’un long texte, fait 6 vérifications de qualité (dont deux appels d’outils), élimine ce qui casse et garde le plus rapide. Si le gagnant échoue, llama.cpp prend le relais tout de suite. Après la mise à jour d’un moteur, l’arène se relance seule.
- Les jeux et le montage vidéo partagent la carte graphique avec Fabro. Ferme-les pour les longues tâches.

## Petit modèle par défaut, gros modèle au besoin
Garde un modèle rapide au quotidien. Quand une réponse demande plus, le bouton **Demander au gros modèle** envoie la même conversation à un modèle plus gros (local ou en ligne), sans recommencer.

## Fournisseurs en ligne
Dans les Réglages, ajoute une clé OpenAI, Anthropic, Gemini, Mistral, OpenRouter, Groq ou de tout service compatible OpenAI. Une fois la clé tapée, la liste des modèles du fournisseur apparaît. Les clés restent sur ton ordinateur ; seuls les messages que tu envoies à ce modèle en sortent.

## Images
Un modèle qui voit lit les images que tu joins. Un modèle qui ne voit pas demande d’abord au modèle de vision de Fabro Cloud de les décrire, puis répond à partir de cette description. Fabro te le signale.

## Contexte
Chaque modèle a une fenêtre de contexte : la quantité de texte qu’il garde en tête d’un coup. Fabro construit ses instructions pour qu’elles tiennent dedans. Il lit les longs documents et les [bases de connaissances](docs-projects.html) par parties plutôt que d’un bloc.
