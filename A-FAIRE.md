# Livre audio : à faire (point du 3 déc. 2026)

## Où on en est
- L'app est **finie et testée en code** sur la branche `feat/livre-audio` : 111 tests OK, vérification des types, lint et compilation OK.
- **Jamais essayée en vrai** : ni dans un navigateur, ni sur iPhone, ni avec la vraie clé ElevenLabs.
- Docs : [design](docs/superpowers/specs/2026-12-02-livre-audio-design.md) · [plan](docs/superpowers/plans/2026-12-03-livre-audio.md) · [README (mode d'emploi)](README.md)

## 1. Décider quoi faire de la branche
Choisir une option :
- fusionner `feat/livre-audio` dans `main` sur le Mac
- ou la pousser sur GitHub et ouvrir une pull request
- ou la laisser telle quelle pour l'instant

## 2. Premier vrai test
1. Copier `.env.local.example` en `.env.local` et y coller la clé ElevenLabs.
2. `npm install` (si besoin), puis `npm run go`.
3. Sur le Mac : ⚙️, choisir une voix, importer un PDF, regarder les chapitres cochés, puis « Générer ».
4. Vérifier que les crédits dépensés correspondent à peu près à l'estimation affichée.

## 3. Checklist iPhone (là où les bugs risquent d'être)
- [ ] Ouvrir l'adresse affichée par `npm run go` (même wifi) et autoriser Node dans le pare-feu du Mac si macOS le demande.
- [ ] Lancer « Générer » et laisser passer **un changement de morceau** (après environ 5 min) : l'audio doit enchaîner sans coupure.
- [ ] Refaire la même chose **avec l'écran verrouillé**.
- [ ] Choisir un autre chapitre **avant** d'appuyer sur lecture : il doit démarrer au début du chapitre.
- [ ] Minuteur de sommeil 15 min, écran verrouillé.
- [ ] Minuteur « Fin du chapitre ».
- [ ] Onglet PDF : la page s'affiche et tourne toute seule avec la voix.
- [ ] Onglet Focus, puis garder une phrase (🔖) : elle apparaît aussi sur le Mac.
- [ ] Écouter sur le Mac, puis ouvrir le téléphone : il doit reprendre au bon endroit.
- [ ] Vérifier le surlignage mot à mot en vitesse 1× et 2×.

## 4. Petits défauts connus : corrigés le 3 déc. (non commités)
- **Lecteur :** les rafraîchissements toutes les 3 s ne rechargent plus le texte du livre (`?lite=1`) ; en PDF la page repart en haut ; ↑/↓ font défiler la page (phrase précédente/suivante : **Maj + ←/→**) ; le menu ⋯ se ferme en cliquant à côté ou avec Échap ; le panneau marque-pages se ferme avec Échap et bloque les raccourcis derrière lui.
- **Écrans :** un fichier non-PDF ou un PDF abîmé donne un message clair ; la page de réglages d'un livre introuvable a un bouton retour ; sur petit écran (< 560 px) les onglets passent sur une 2ᵉ ligne (vérifié à 360 px).
- **Lancement :** « lancé » s'affiche une fois que le serveur répond, avec « Pour arrêter : Ctrl + C » ; le README le dit aussi.
- **Tests ajoutés (89 → 111) :** progression en %, génération d'un chapitre entier (et arrêt à la 1ʳᵉ erreur), cas limites du découpage en phrases, import non-PDF, détail allégé.
- Reste à voir : sur 360 px, le bouton « Générer ce chapitre (≈ … crédits) » passe sur 2 lignes (lisible, pas gênant).

## 5. Idées pour la phase 2 (prévues dans le design)
- Résumé « Précédemment… » quand on reprend un livre (nécessite un LLM).
- Définition d'un mot au clic.
- PDF scannés (OCR) et EPUB.
- Voix gratuite de secours quand les crédits sont épuisés (décidé : pas pour l'instant).

## Pour démarrer la prochaine conversation
> « Lis A-FAIRE.md. J'ai fait le test iPhone, voilà ce qui marche ou pas : … »
