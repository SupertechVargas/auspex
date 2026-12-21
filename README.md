# Auspex

> Le nom vient du latin *auspex*, celui qui lit les signes. Projet indépendant, sans lien avec un éditeur de jeux ou une autre marque.

Tableau de bord temps réel et boîte à outils de maintenance pour Mac Apple Silicon : températures, charge de chaque cœur, mémoire, stockage, réseau, watts entrants et consommés, santé de la batterie et du SSD, ports USB-C et appareils branchés (iPhone compris), nettoyage par la Corbeille, désinstalleur d'applis, restes d'applis supprimées, doublons, mises à jour des applis, contrôle anti-logiciels malveillants, connexions réseau par appli, historique sur 30 jours, diagnostic des plantages, bilan de santé noté sur 100 et rapport de maintenance en PDF.

- **Tes données restent sur le Mac** : rien de personnel n'est envoyé. Sorties réseau : une mesure de latence en continu vers 1.1.1.1 (ou le serveur choisi dans Réglages) et la résolution de apple.com, la vérification de version sur GitHub, `softwareupdate` (Apple) pendant le bilan, les flux de mise à jour de tes applis, et le test de débit si tu le lances.
- **Prudent** : tout ce qu'Auspex nettoie part à la Corbeille ; Touch ID protège l'ouverture et les actions.
- **Sans dépendance** : Python 3 de macOS, Swift et les frameworks d'Apple. Aucun paquet à installer.

## Pré-requis
- Mac Apple Silicon (M1 à M4…), macOS 13 ou plus récent.
- Les outils en ligne de commande d'Apple (pour `swiftc` et `python3`) : `xcode-select --install`.

## Installer
### En une ligne (Mac Apple Silicon, macOS 13+)
```bash
curl -fsSL https://raw.githubusercontent.com/SupertechVargas/auspex/main/install.sh | bash
```
Le script est court et lisible avant exécution : [install.sh](install.sh). Il vérifie le Mac, télécharge le code, le **compile sur ta machine** (donc aucun avertissement Gatekeeper), vérifie l'empreinte de macmon et installe l'app dans `~/Applications`, sans droits administrateur. Si les outils d'Apple manquent, il lance leur installation et te demande de relancer la même ligne.

### À la main
```bash
git clone https://github.com/SupertechVargas/auspex.git
cd auspex
./build.sh
open ~/Applications/Auspex.app
```
`build.sh` télécharge [macmon](https://github.com/vladkens/macmon) (MIT) et vérifie son empreinte SHA-256, compile l'app, y embarque le serveur et l'installe dans `~/Applications`.

### Avertissement de macOS au premier lancement
L'app est signée « ad hoc » (sans compte développeur Apple payant), donc **ni signée par un développeur identifié ni notarisée**. Si tu la compiles toi-même avec `build.sh`, macOS l'ouvre normalement. Si tu récupères une app déjà compilée par quelqu'un d'autre, macOS la bloque : Réglages Système → Confidentialité et sécurité → « Ouvrir quand même ». Compiler soi-même reste la méthode recommandée : tu sais exactement ce que tu lances.

## Utiliser
- La fenêtre s'ouvre après Touch ID. L'icône dans la barre des menus affiche température et mémoire.
- Menu de la barre des menus : ouverture à la connexion, notifications d'alerte, verrou Touch ID, journal CSV.
- Sans l'app : `src/start.command` lance le serveur et ouvre le navigateur (adresse avec clé d'accès).

| Page | Contenu |
|---|---|
| Vue d'ensemble | Tableau de bord en widgets à jauges animées (puce dessinée en direct, températures, CPU, GPU, mémoire, SSD, réseau, Internet, consommation, batterie, fluidité, ventilateur, graphiques…). Bouton « Personnaliser » : ajouter, retirer, déplacer (glisser ou flèches du clavier), 5 tailles par widget ; la disposition est gardée |
| Mémoire et applis | Verdict en clair, pression mémoire, swap, applis ouvertes (bouton Quitter), onglets Safari et Chrome, mémoire par appli sur 24 h et 7 j, « Libérer de la mémoire », purge du cache disque |
| Stockage | Où va ton SSD, analyse (caches, journaux, installateurs, gros fichiers), carte des dossiers en liste ou en anneau (on l'ouvre dossier par dossier), fichiers iCloud gardés sur le Mac (et les libérer), santé du SSD lue directement dans son contrôleur (usure, téraoctets écrits, erreurs), doublons, gros fichiers oubliés, mise à la Corbeille |
| Réseau | Mac → box → Internet, latence, pertes, débits, test de débit, qui utilise ta connexion, à quels serveurs parle chaque appli |
| Énergie et capteurs | Consommation CPU/GPU/RAM, charge de chaque cœur, batterie, ventilateur |
| Alimentation et ports | Watts du chargeur vers le Mac, la machine et la batterie ; santé de la batterie (même chiffre que Réglages Système) ; profils USB-PD ; ports USB-C en direct, nommés « du fond » ou « de devant » ; appareil en charge avec sa puissance ; iPhone ou iPad branché : nom, charge et santé de sa batterie |
| Historique | 24 h, 7 j ou 30 j (températures, mémoire, consommation, batterie, Internet, SSD), export CSV, usure de la batterie et projection sous 80 % (après 14 jours de relevés) |
| Diagnostic | Redémarrages imprévus, plantages et rapports de macOS, processus qui chauffent ou vident la batterie, coupures réseau horodatées |
| Bilan de santé | Note sur 100 avec un conseil par point, boutons vers le bon réglage (coupe-feu, Time Machine), contrôle anti-logiciels malveillants (XProtect, signature des programmes lancés automatiquement, extensions de navigateur), bilan automatique avec rappel d'entretien hebdomadaire, rapport de maintenance PDF A4 |
| Réglages | Langue (français, anglais), thème, couleur d'accent (ou couleur libre), export et import du thème en fichier, densité, taille du texte, animations ; rafraîchissement, durée de l'historique, journal CSV, seuils d'alerte ; Touch ID, notifications, ouverture à la connexion, mises à jour. Raccourcis ⌘1 à ⌘9 et ⌘, |
| Outils de maintenance | Mises à jour des applis, restes d'applis déjà supprimées, cache DNS, Finder, Dock, vérification du SSD, Spotlight, programmes lancés au démarrage (désactivables), désinstalleur |

## Créer un widget
Chaque widget est un petit fichier dans `src/web/widgets/`, chargé automatiquement. Voir [CONTRIBUTING.md](CONTRIBUTING.md) (en français et en anglais).

## Widget du bureau (expérimental)
Le code d'un widget WidgetKit est dans `app/widget/`. Signé « ad hoc », sans équipe Apple, macOS le trouve mais l'arrête dès son démarrage : il n'est donc construit que sur demande (`AUSPEX_WIDGET=1 ./build.sh`). Il faudrait le signer avec une équipe Apple (le compte gratuit dans Xcode suffit peut-être) pour qu'il s'affiche.

## Mises à jour
« Rechercher une mise à jour… » (menu Auspex) et, si l'option est active, une vérification par semaine sur les publications GitHub du projet. Rien n'est installé sans ton accord, et l'archive n'est acceptée que si sa signature Ed25519 correspond à la clé publique inscrite dans l'app. L'ancienne version part à la Corbeille. Une app compilée soi-même se met à jour avec `git pull` puis `./build.sh`.

## Tests
`python3 tests/run.py` : réglages, sécurité du serveur (jeton, hôte, origine, chemins), Touch ID exigé sur chaque action qui modifie le Mac, syntaxe JavaScript, widgets, absence de données personnelles. Lancés aussi par GitHub Actions à chaque push et pull request.

`python3 tests/budget.py` : lance Auspex sans fenêtre, attend qu'il passe en veille et échoue s'il dépasse son budget (60 Mo, 1,5 % d'un cœur). Environ 2 minutes, sur Mac uniquement.

`tests/recette.js` : à coller dans la console de la page d'Auspex. Il clique chaque bouton de chaque page et signale ceux qui ne font rien, sans jamais modifier le Mac (les actions sont interceptées).

## Sécurité
Voir [SECURITY.md](SECURITY.md) : serveur limité à 127.0.0.1 avec jeton secret jamais servi par le réseau, Corbeille plutôt que suppression, commandes fixes, Touch ID.

## Limites
- La mémoire par appli est celle du Moniteur d'activité, compression comprise. macOS la cache pour ses propres processus : ils sont marqués « ≥ ».
- Les watts sont mesurés côté câble, après le chargeur : un wattmètre placé avant le chargeur affiche davantage (pertes du chargeur).
- Un seul Auspex à la fois par Mac (port 8765).
- Données locales : historique et bilan dans `~/Library/Logs/Auspex`, réglages dans `~/Library/Application Support/Auspex`. Rien n'est envoyé ailleurs.

## Nouveautés
Voir [CHANGELOG.md](CHANGELOG.md).

## Licence
MIT pour Auspex. Composants tiers : voir [THIRD_PARTY.md](THIRD_PARTY.md).
