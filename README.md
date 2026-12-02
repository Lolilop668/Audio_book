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

## Voix et crédits

- La voix se choisit dans les réglages (⚙️) de l'appli.
- La génération audio utilise tes crédits ElevenLabs, chapitre par chapitre.

## Où sont mes données ?

Tes livres et les fichiers audio sont dans le dossier `data/`. Ne le supprime pas si tu veux garder ta bibliothèque.
