# Nuit Douce 🌙

Une petite app web pour s'endormir plus facilement : sons apaisants, respiration guidée, minuteur d'arrêt progressif et rituel du soir. Elle tourne entièrement dans le navigateur, sans compte, sans serveur et sans publicité. Rien n'est envoyé nulle part : vos réglages restent sur votre téléphone.

## Ce qu'elle fait

- **Sons apaisants** : pluie, vagues, vent, bruit brun, rose et blanc. Ils sont créés en direct dans le navigateur (aucun fichier audio à télécharger) et se mélangent, chacun avec son volume.
- **Arrêt progressif** : 15, 30, 45, 60 ou 90 minutes. Le son baisse doucement pendant les dernières minutes, puis s'arrête.
- **Respiration guidée** : cohérence cardiaque 5-5, méthode 4-7-8 et respiration carrée, avec un cercle qui grandit et rapetisse et un petit son pour suivre les yeux fermés.
- **Rituel du soir** : une liste d'étapes à cocher, que vous pouvez modifier. Elle se décoche toute seule chaque soir.
- **Vider sa tête** : un bloc-notes pour poser ce qui vous trotte dans la tête.
- **Pensée pour la nuit** : fond noir, luminosité réglable, teinte rouge, écran noir avec l'heure très discrète, option pour garder l'écran allumé.
- **Hors ligne** : une fois ouverte, l'app marche sans connexion.

## L'installer sur iPhone

1. Ouvrez l'adresse de l'app dans **Safari**.
2. Touchez le bouton **Partager**, puis **Sur l'écran d'accueil**.
3. Lancez-la depuis l'icône : elle s'ouvre en plein écran, comme une vraie app.

Conseils :
- Si vous n'entendez rien, vérifiez le volume et le mode silencieux.
- Sur iPhone, Safari coupe souvent le son quand l'écran se verrouille. Laissez l'option « Garder l'écran allumé » activée et touchez la lune en haut à droite pour passer en écran noir. Touchez deux fois l'écran pour revenir.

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
