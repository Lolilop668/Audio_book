# Livre audio

Lis tes livres en français, avec une voix qui lit à voix haute. Ça tourne sur ton Mac, et tu l'ouvres sur ton iPhone (même wifi).

## 1. Installer (une seule fois)

1. Ouvre le Terminal, va dans le dossier du projet.
2. Tape `npm install` puis Entrée.

## 2. Mettre ta clé ElevenLabs (une seule fois)

1. Copie le fichier `.env.local.example` et renomme la copie `.env.local`.
2. Ouvre `.env.local` et colle ta clé après `ELEVENLABS_API_KEY=`.
3. Ne partage jamais ce fichier.

## 3. Lancer

1. Dans le Terminal, tape `npm run go` puis Entrée.
2. Attends le message `📚 Livre audio est lancé`.
3. Garde cette fenêtre ouverte tant que tu lis.
4. Pour arrêter : clique dans cette fenêtre du Terminal et appuie sur Ctrl + C.

## 4. Ouvrir sur ton iPhone

1. Connecte ton iPhone au même wifi que le Mac.
2. Ouvre Safari et tape l'adresse affichée à côté de « Sur ton téléphone ».
3. Pour l'avoir comme une appli : touche le bouton Partager, puis « Ajouter à l'écran d'accueil ».

## 5. Garder le Mac éveillé

Pour que le Mac ne se mette pas en veille pendant l'écoute, ouvre un autre Terminal et tape :

```
caffeinate -dis
```

Pour arrêter, appuie sur Ctrl + C.

## 6. Pare-feu (première fois seulement)

La première fois, macOS peut demander si « node » peut accepter les connexions. Clique sur **Autoriser**, sinon ton iPhone ne pourra pas se connecter.

## 7. La prof de français (IA gratuite, en local)

Quand tu ajoutes un livre, une IA le lit et en fait une analyse comme une prof de français : résumé, idées à retenir, thèmes, personnages, citations, avis. Tu peux aussi lui poser des questions (bouton ✦ dans le lecteur, ou « Analyse et questions » dans la bibliothèque).

C'est gratuit : le modèle tourne sur ton Mac avec Ollama. À faire une seule fois :

```
brew install ollama
brew services start ollama
ollama pull gemma3:12b
```

Le téléchargement du modèle fait environ 8 Go. L'analyse d'un livre prend quelques minutes ; tu peux écouter pendant ce temps. Si le Mac rame, prends un modèle plus léger : `ollama pull gemma3:4b` puis ajoute `AI_MODEL=gemma3:4b` dans `.env.local`.

## Voix et crédits

- La voix se choisit dans les réglages (⚙️) de l'appli.
- La génération audio utilise tes crédits ElevenLabs, chapitre par chapitre.

## Où sont mes données ?

Tes livres et les fichiers audio sont dans le dossier `data/`. Ne le supprime pas si tu veux garder ta bibliothèque.
