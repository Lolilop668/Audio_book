# Livre audio : conception

Date : 2026-12-02

## Pourquoi

Le propriétaire de ce projet a un TDAH. Il a vraiment envie de lire et de se cultiver, mais il n'arrive pas à accrocher à un livre papier ou à un PDF. L'outil transforme ses PDF en livres audio grâce à son abonnement ElevenLabs. Pendant l'écoute, il peut suivre le texte, régler la vitesse et tourner les pages comme sur une liseuse.

**Réussite** : il finit des livres, à son rythme (« petit à petit »), et en retient quelque chose.

## Utilisateur et usage

- Un seul utilisateur, lui. Pas de comptes.
- Usage devant l'ordi (Mac) et sur le téléphone, **à la maison** (même wifi).
- Lecture lente et progressive : un chapitre à la fois.

## Objectifs (v1)

1. Importer un PDF. Le texte est extrait et découpé en **chapitres**, puis chaque chapitre en **segments** courts (voir Décisions techniques). Après l'import, un écran **liste les chapitres** avec une case « à lire ». Préface, notes, bibliographie, index, mentions légales, etc. sont décochés par défaut (repérés par leur titre) ; il peut changer les cases à tout moment. Un chapitre décoché n'est jamais généré ni enchaîné. Pas d'édition du texte en v1. *(choix de Claude)*
2. Générer l'audio **à la demande**, segment par segment, avec ElevenLabs. Ne jamais convertir un livre entier d'un coup.
3. Mettre en cache chaque audio généré : réécouter ne coûte aucun crédit.
4. Un lecteur avec :
   - vitesse de 0,5× à 3× (côté navigateur, sans coût en crédits) ;
   - lecture/pause, ±15 s, phrase précédente/suivante ;
   - **surlignage mot à mot** synchronisé, grâce aux timestamps renvoyés par ElevenLabs ;
   - **vue PDF** : les pages du PDF d'origine, qui tournent toutes seules pour suivre l'audio, avec tourne-page manuel ;
   - **vue texte** : le texte du segment, avec le mot en cours surligné ;
   - **mode focus** : seulement la phrase en cours, en gros, au centre de l'écran ;
   - minuteur de sommeil (15/30/45 min, fin du chapitre).
5. Une progression sauvegardée par livre (segment et position). Elle est partagée entre l'ordi et le téléphone, puisqu'il n'y a qu'un seul serveur.
6. Des éléments de motivation :
   - barre de progression du livre et « encore X min pour finir ce chapitre » ;
   - série de jours d'écoute et minutes écoutées aujourd'hui ou cette semaine ;
   - marque-page sur une phrase (« ce qui m'a marqué »), avec la liste des phrases gardées pour chaque livre.
7. Une jauge de crédits ElevenLabs : crédits restants ce mois-ci, et coût estimé d'un segment **affiché avant** de le générer.
8. Un bouton pour supprimer l'audio d'un livre (le texte, la progression et les marque-pages restent).

## Hors périmètre (v1)

- Accès hors de la maison, mise en ligne, comptes, partage.
- App native iOS/Android.
- Résumé « Précédemment… » et définition d'un mot au clic. Ces deux fonctions demandent un LLM : ce sera la **phase 2**, avec une architecture qui permet de les ajouter facilement.
- OCR des PDF scannés. En v1, un PDF sans texte est détecté et un message clair explique pourquoi il n'est pas pris en charge.
- Formats autres que le PDF (EPUB, etc.).
- Voix de secours gratuite quand les crédits sont épuisés. **Décision du propriétaire** : on attend le mois suivant (ou il rachète des crédits). L'outil prévient avant d'être à sec. Le module de synthèse reste derrière une interface simple (`generateSegment(text, voice) → {audio, alignment}`) pour pouvoir ajouter un autre moteur plus tard.

## Ce qui serait un échec, même si ça marche techniquement

- Dépenser des crédits sans s'en rendre compte. Aucune génération ne se lance sans action explicite et sans afficher son coût, sauf le préchargement du segment suivant décrit plus bas.
- Une interface chargée et distrayante. Le public est TDAH : peu d'éléments à l'écran et une seule action évidente à la fois.
- Perdre sa place dans un livre.
- Des coupures pendant l'écoute entre deux morceaux d'audio.

## Contraintes

- **ElevenLabs Creator** : environ 100 000 crédits par mois. Le modèle `eleven_flash_v2_5` coûte environ 0,5 crédit par caractère, soit environ 200 000 caractères par mois (3 à 4 h d'écoute). Un roman fait environ 400 000 à 500 000 caractères.
- Tout tourne sur le Mac du propriétaire. Les fichiers restent en local. Le téléphone y accède par le réseau local.
- iPhone en HTTP sur le réseau local : pas de PWA complète, mais l'ajout à l'écran d'accueil et la lecture audio fonctionnent. Les contrôles sur l'écran verrouillé passent par la Media Session API.
- Livres principalement **en français**.
- Usage strictement personnel des PDF (droits d'auteur) : rien n'est exposé sur Internet.

## Approches envisagées

| Approche | Avantages | Inconvénients |
|---|---|---|
| **A. Hébergé en ligne** (Vercel + Supabase, mot de passe) | Accessible partout, téléphone dans les transports | Comptes à créer, stockage gratuit limité à 1 Go, mise en veille de Supabase, fichiers en ligne |
| **B. Local sur le Mac, téléphone via le wifi** (**choisie**) | Simple, gratuit, tout reste chez soi, rien à créer | Ne marche qu'à la maison, avec le Mac allumé |
| C. App native mobile | Expérience mobile parfaite | Beaucoup plus de travail pour un gain minime : écartée |

**Choix du propriétaire : B.**

## Décisions techniques (choix de Claude, le propriétaire a délégué le « comment »)

- **Stack** : Next.js (App Router) + TypeScript, en un seul processus. Lancement avec `npm start`, écoute sur `0.0.0.0:3000`.
- **Stockage** : SQLite (`node:sqlite`, intégré à Node 26, pas de compilation native) pour les livres, segments, progression, marque-pages et statistiques. Les fichiers vont dans `data/` (PDF, audio MP3, JSON d'alignement).
- **Extraction** : `pdfjs-dist`, côté serveur pour le texte et côté client pour afficher les pages.
  - Découpage *(choix de Claude)* : **deux niveaux**.
    - **Chapitre** : vient de la table des matières du PDF si elle existe. Sinon, on fait des blocs d'environ 20 000 caractères, coupés en fin de paragraphe.
    - **Segment** : un morceau d'un chapitre d'**environ 5 000 caractères au maximum** (≈ 5 min d'audio, ≈ 2 500 crédits), coupé en fin de phrase. C'est l'unité de génération, de cache et de coût.
    - Un chapitre de 80 000 caractères devient donc environ 16 segments. Aucun clic ne peut coûter plus d'un segment, sauf « générer tout le chapitre », qui affiche alors le total.
    - L'interface parle en chapitres (« ch. 5/20 », « encore X min pour finir ce chapitre », minuteur « fin du chapitre »). Le lecteur enchaîne les segments d'un chapitre sans coupure : l'élément audio suivant est préchargé et démarre sur `ended`.
  - Pour chaque segment, on garde le **numéro de page de chaque caractère**. Ça sert à faire tourner les pages automatiquement.
  - Nettoyage : en-têtes et pieds de page répétés, numéros de page, césures de fin de ligne.
- **Synthèse** : `POST /v1/text-to-speech/{voice_id}/with-timestamps`, modèle `eleven_flash_v2_5`, format `mp3_44100_64`.
  - Un segment (≤ 5 000 caractères) est envoyé en 2 requêtes d'environ 2 500 caractères, coupées en fin de phrase : environ 2 appels avant la première écoute.
  - Les MP3 sont concaténés et les alignements recalés en temps, ce qui donne un seul fichier audio et un seul fichier d'alignement par segment.
  - On passe `previous_text` et `next_text` pour garder une intonation continue.
- **Préchargement** : quand l'écoute d'un segment atteint 50 %, le **segment** suivant (jamais plus d'un) est généré automatiquement, **seulement si** l'option « enchaîner » est activée (activée par défaut) et que ce segment appartient à un chapitre coché. Son coût est affiché dans la jauge.
- **Garde-fou crédits** *(choix de Claude)* : l'enchaînement automatique s'arrête quand le solde passe sous un seuil réglable (défaut : 10 000 crédits). Au-delà, chaque génération demande un clic.
- **Crédits** : `GET /v1/user/subscription` (`character_count`, `character_limit`).
- **Voix** : choisie dans une liste de voix ElevenLabs. Le choix est global, avec une valeur par défaut, et modifiable par livre. *(choix de Claude)* Changer de voix ne touche pas l'audio déjà généré : les anciens segments gardent l'ancienne voix (la voix fait partie de la clé du cache). Un bouton « régénérer avec la nouvelle voix » existe par chapitre, avec son coût affiché.
- **Clé API** : dans `.env.local` (`ELEVENLABS_API_KEY`). Elle n'est jamais envoyée au navigateur.
- **Synchro texte/audio** : l'alignement par caractère d'ElevenLabs est regroupé en mots et en phrases. Le client suit `audio.currentTime` pour surligner le mot en cours, savoir quelle phrase est la courante et quelle page PDF afficher.
- **Réseau local** : pas d'authentification en v1 (réseau de la maison). Au démarrage, l'URL à ouvrir sur le téléphone est affichée (`http://<nom>.local:3000` et l'adresse IP).

## À quoi ça ressemble (esquisse)

Bibliothèque :
```
┌──────────────────────────────────────────┐
│  Ma bibliothèque              ⚡ 84k cr.  │
│  🔥 4 jours d'affilée · 23 min aujourd'hui│
│                                          │
│  [couverture]  Sapiens                   │
│                ████████░░░░  ch. 5/20    │
│                ▶ Reprendre               │
│                                          │
│  [+ Ajouter un PDF]                      │
└──────────────────────────────────────────┘
```

Lecteur (vue texte / PDF / focus via onglets) :
```
┌──────────────────────────────────────────┐
│ ← Sapiens · Chapitre 5     [Texte|PDF|Focus]
│                                          │
│  …les chasseurs-cueilleurs connaissaient │
│  leur environnement mieux que [quiconque]│
│  aujourd'hui. Ils savaient…              │
│                                          │
│ ──●──────────────  12:40 / 31:05         │
│ encore 18 min pour finir ce chapitre     │
│   ⏪15   ⏮ phrase   ▶   phrase ⏭   15⏩    │
│   1.25×        🔖 garder cette phrase  🌙 │
└──────────────────────────────────────────┘
```

Si un segment n'est pas encore généré, le bouton ▶ devient « Générer ce chapitre (≈ 4 800 crédits) ».

## Laissé au builder

- La structure exacte du code et le schéma SQL.
- Le style visuel : sobre, lisible, avec un thème sombre et un thème clair, une grande typo et une police de lecture confortable.
- Les heuristiques précises de nettoyage du texte.
- Les raccourcis clavier sur ordinateur (espace, flèches, +/− pour la vitesse).
- La gestion des erreurs ElevenLabs (quota dépassé, réseau) : message clair, aucun audio partiel enregistré comme terminé.
