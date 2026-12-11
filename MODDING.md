# Mods de Fabro (0.7)

Un mod change l'interface de Fabro ou y ajoute des choses. Il tourne avec les mêmes droits que l'interface :
installe seulement des mods en qui tu as confiance. Un mod importé ne fait rien tant que tu ne l'actives pas.

## Installer

Réglages › Extensions › Mods :

- **Importer un mod** : un fichier `.js`, `.css` ou `.json`.
- **Importer depuis un lien** : une adresse `fabro.ufstudios.eu/s/…` publiée par quelqu'un.

Les thèmes sont des mods de couleurs (Réglages › Extensions › Thèmes).

## Formats

- `mon-mod.css` : du CSS ajouté à la fenêtre.
- `mon-mod.js` : du JavaScript lancé une fois dans la fenêtre, avec l'objet `fabro`.
- `mon-mod.json` : `{ "name": "…", "description": "…", "css": "…", "js": "…" }`.
- Thème `.json` : `{ "name": "…", "colors": { "bg": "#…", "text": "#…", "accent": "#…" } }`, ou `{ "name": "…", "css": "…" }`.

## API (`fabro.mod`)

```js
// Une entrée dans la barre latérale et sa page
fabro.mod.panel({ id: 'minuteur', title: 'Minuteur', icon: 'clock', render(el) {
  el.innerHTML = '<h3>Minuteur</h3><button>Démarrer</button>';
} });

// « /majuscules bonjour » dans la barre de chat
fabro.mod.command('majuscules', { description: 'Met en majuscules', run(args, api) {
  api.insert(args.toUpperCase());   // écrit dans la barre de chat
  // api.send('…') envoie un message à l'IA
} });

// Avant chaque envoi (peut renvoyer un texte modifié) et après chaque réponse
fabro.mod.on('send', (texte) => texte);
fabro.mod.on('reply', (texte) => console.log(texte.length));

fabro.mod.notice('Mod chargé.');
```

Les icônes sont celles de Fabro (`clock`, `star`, `book`, `code`, `chat`, `folder`…).

## Publier

Réglages › Mods › bouton Partager d'un mod (ou Thèmes › Publier). Il faut un compte Fabro. Le lien affiche le code
du mod et explique comment l'importer.

## IA dans les artefacts

Les artefacts (pages, apps) peuvent utiliser le modèle local, après accord de l'utilisateur :

```js
const r = await fabro.ai.chat([{ role: 'user', content: 'Corrige : ' + reponse }]);
fabro.ai.stream(messages, (mot) => sortie.textContent += mot);
```
