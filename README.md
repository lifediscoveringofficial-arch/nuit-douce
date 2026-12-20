# Nuit Douce 🌙

Une app web pour s'endormir plus facilement : sons apaisants, respiration guidée, relaxations, réveil doux et journal du sommeil. Elle tourne entièrement dans le navigateur, sans compte, sans serveur et sans publicité. Rien n'est envoyé nulle part : vos réglages restent sur votre téléphone.

## Ce qu'elle fait

- **14 sons apaisants** : pluie, orage, vagues, ruisseau, vent, feu de bois, nuit d'été (grillons), ventilateur, bruits brun, rose et blanc, bol chantant, musique douce qui évolue sans fin, ondes lentes (battements binauraux, au casque). Tout est fabriqué en direct dans le navigateur, sans fichier audio.
- **Ambiances toutes prêtes** (Bord de mer, Chalet en hiver, Forêt endormie…), un bouton **Surprise**, et vos propres **mélanges enregistrés**.
- **Variation naturelle** : les volumes bougent doucement, comme dans la nature, pour que l'oreille ne se lasse pas.
- **Arrêt progressif** de 15 minutes à 2 heures : le son baisse lentement, puis s'arrête.
- **Respiration guidée** : cohérence 5-5, 4-7-8, détente 4-6, double inspiration et respiration carrée, avec un cercle animé, un petit son et, si on le souhaite, une voix.
- **Relaxations guidées et histoire du soir**, lues par la voix du téléphone : scan du corps, plage au crépuscule, histoire du gardien du phare, déposer la journée, décompte lent.
- **Mode « Je vais dormir »** : lance vos sons, passe en écran noir et note l'heure du coucher. Le matin, « Je suis réveillé » enregistre la nuit et vous demande comment vous avez dormi.
- **Réveil doux** : le son (carillons, musique douce, oiseaux ou vagues) monte très progressivement pendant 5, 15 ou 30 minutes jusqu'à l'heure choisie.
- **Journal du sommeil** : durée moyenne, heure moyenne de coucher, régularité, qualité ressentie, graphique des 14 dernières nuits, ajout manuel.
- **Calculateur de cycles** : à quelle heure se coucher pour se lever à l'heure voulue, ou à quelle heure se lever si l'on se couche maintenant.
- **Rappel du coucher** ajouté au Calendrier de l'iPhone (fichier .ics, rappel tous les soirs).
- **Rituel du soir** à cocher et bloc-notes « Vider sa tête ».
- **Pensée pour la nuit** : fond noir, luminosité réglable, teinte rouge, écran noir automatique avec l'heure très discrète, écran toujours allumé.
- **Vos données restent chez vous** : rien n'est envoyé. Export et import d'une sauvegarde depuis les réglages.
- **Hors ligne** : une fois ouverte, l'app marche sans connexion.

Les textes des relaxations sont originaux. L'app ne donne pas de conseil médical.

## L'installer sur iPhone

1. Ouvrez l'adresse de l'app dans **Safari**.
2. Touchez le bouton **Partager**, puis **Sur l'écran d'accueil**.
3. Lancez-la depuis l'icône : elle s'ouvre en plein écran, comme une vraie app.

Conseils :
- Si vous n'entendez rien, vérifiez le volume et le mode silencieux.
- Sur iPhone, Safari coupe souvent le son quand l'écran se verrouille. Laissez l'option « Garder l'écran allumé » activée, branchez le téléphone et utilisez l'écran noir (la lune en haut à droite). Touchez deux fois l'écran pour revenir.
- Le réveil doux ne sonne que si l'app reste ouverte : gardez un vrai réveil en secours pour les matins importants.
- Pour des voix plus naturelles : Réglages de l'iPhone, Accessibilité, Contenu énoncé, Voix, puis téléchargez une voix française améliorée.

## La publier avec GitHub Pages

1. Mettez ces fichiers à la racine d'un dépôt GitHub.
2. Dans le dépôt : **Settings → Pages → Build and deployment**, choisissez **Deploy from a branch**, la branche `main` et le dossier `/ (root)`.
3. Après une minute, l'app est en ligne à l'adresse `https://<votre-nom>.github.io/<nom-du-depot>/`.

## L'essayer sur un ordinateur

Il suffit d'ouvrir `index.html` dans un navigateur. Pour tester le mode hors ligne, servez le dossier en local, par exemple :

```
python3 -m http.server 8000
```

puis ouvrez http://localhost:8000.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `index.html` | La page de l'app |
| `style.css` | L'apparence (thème sombre) |
| `app.js` | Les sons, la respiration, le minuteur, le rituel |
| `sw.js` | La mise en cache pour l'usage hors ligne |
| `manifest.webmanifest` | Le nom et l'icône pour l'écran d'accueil |
| `icons/` | Les icônes |

## Licence

MIT, voir [LICENSE](LICENSE).
