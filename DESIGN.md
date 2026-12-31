# Design : rucher de Navailles-Angos

Direction choisie par l'utilisateur le 31 décembre 2026 : classique, lisible, thème abeille et miel. Les valeurs font foi dans `styles.css` (bloc `:root`) ; ce fichier les décrit.

## Principes

- La réponse d'abord : une bande pleine largeur à la couleur du verdict, avec la phrase en grand.
- Chaque jour à venir est une alvéole de la couleur de son verdict. Sur téléphone, les alvéoles deviennent des lignes.
- La couleur ne porte jamais seule l'information : chaque verdict est aussi écrit.
- Typographie classique, sans capitales forcées ni lettrage décoratif.

## Couleurs

| Jeton | Valeur | Rôle |
|---|---|---|
| `--blanc-ruche` | `#FFF6DC` | fond de page (crème miel) |
| `--blanc-frais` | `#FFFDF6` | blocs, champs, section des repères |
| `--encre` | `#3A2510` | texte, en-tête, pied (brun) |
| `--encre-douce` | `#6A4F31` | texte secondaire |
| `--trait` | `#E6CF96` | filets, motif d'alvéoles |
| `--vert` | `#2E7140` | verdict « bon jour » |
| `--jaune` | `#F6B21B` | verdict « jour moyen » (miel) |
| `--rouge-basque` | `#A8352A` | verdict « pas de récolte », erreurs |
| `--ardoise` | `#6A4F31` | verdict « hors saison », chargement |
| `--bleu` / `--bleu-fonce` | `#9A5700` / `#7A4400` | actions et liens (ambre foncé), survol |

Texte sur les couleurs de verdict : blanc sur vert, rouge et brun ; brun `--encre` sur miel.

## Typographie

Une seule famille, hébergée dans `fonts/` : Atkinson Hyperlegible Next (400 à 800), choisie pour la lecture en extérieur. Titres en graisse 800, casse normale.

Échelle : `--t-petit` 0,875 rem, `--t-base` 1,0625 rem, `--t-moyen` 1,25 rem, `--t-titre` 2 rem, `--t-grand` 2,5 rem, `--t-geant` 3,25 rem, `--t-monument` 4,25 rem (verdict). Chiffres tabulaires pour les dates et mesures.

## Espaces et formes

- Espaces : `--e-1` à `--e-8` (0,25 à 4,5 rem).
- Rayon `--rayon` 10 px, filet `--filet` 2 px, aucune ombre, aucun dégradé.
- Largeur de contenu `--largeur` 80 rem.
- Motif d'alvéoles : `--alveoles-miel` sur le fond de page, `--alveoles-claires` sur la bande du verdict.

## Composants

- **Bande du verdict** (`.verdict`) : couleur selon `data-verdict` (good, mid, bad, off, loading, error), titre, date et créneau, raison, quatre critères avec icône et état.
- **Alvéole de jour** (`.ruche`) : hexagone, jour, numéro, verdict, température et pluie ; l'alvéole choisie a un contour brun.
- **Bascule** (`.bascule`) : en direct ou exemple en saison.
- **Bouton** (`.bouton`), **lien-bouton** (`.lien`), **champ** (`.champ`), **case à cocher** (`.coche`).
- **Compteur** (`.compteur`) et **conseil** (`.nourrir`) : blocs clairs à filet brun.
- **Ligne de récolte** (`.tampon`).
- **Abeille** : dessin SVG dans l'en-tête et près du titre des jours ; pas d'émoji.

## Mouvement

Transitions de 180 ms. Un seul effet marqué : la bande du verdict se repeint de gauche à droite (240 ms) quand on choisit un jour. Tout est coupé si l'utilisateur demande moins d'animations.

## Points de rupture

68 rem (titres réduits), 54 rem (une colonne), 44 rem (téléphone : jours en lignes).
