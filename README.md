# Auspex

> Le nom vient du latin *auspex*, celui qui lit les signes. Projet indépendant, sans lien avec un éditeur de jeux ou une autre marque.

Tableau de bord temps réel et boîte à outils de maintenance pour Mac Apple Silicon : températures, charge de chaque cœur, mémoire, stockage, réseau, watts entrants et consommés, santé de la batterie, ports USB/Thunderbolt, nettoyage par la Corbeille, désinstalleur d'applis, doublons, historique sur 30 jours, diagnostic des plantages, bilan de santé noté sur 100 et rapport de maintenance en PDF.

- **Local uniquement** : rien n'est envoyé sur Internet (sauf le test de débit, si tu le lances).
- **Prudent** : tout ce qu'Auspex nettoie part à la Corbeille ; Touch ID protège l'ouverture et les actions.
- **Sans dépendance** : Python 3 de macOS, Swift et les frameworks d'Apple. Aucun paquet à installer.

## Pré-requis
- Mac Apple Silicon (M1 à M4…), macOS 13 ou plus récent.
- Les outils en ligne de commande d'Apple (pour `swiftc` et `python3`) : `xcode-select --install`.

## Installer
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
| Mémoire et applis | Pression mémoire, swap, applis ouvertes (bouton Quitter), processus gourmands, purge du cache disque |
| Stockage | Analyse (caches, journaux, installateurs, gros fichiers), doublons identiques octet pour octet, gros fichiers oubliés, mise à la Corbeille |
| Réseau | Mac → box → Internet, latence, pertes, débits, test de débit |
| Énergie et capteurs | Consommation CPU/GPU/RAM, batterie, ventilateur, santé du SSD (si `smartctl` est présent) |
| Alimentation et ports | Watts du chargeur vers le Mac, la machine et la batterie ; santé de la batterie ; profils USB-PD ; ports et appareils USB |
| Historique | 24 h, 7 j ou 30 j (températures, mémoire, consommation, batterie, Internet, SSD), export CSV, usure de la batterie et projection sous 80 % (après 14 jours de relevés) |
| Diagnostic | Redémarrages imprévus, plantages et rapports de macOS, processus qui chauffent ou vident la batterie, coupures réseau horodatées |
| Bilan de santé | Note sur 100 avec un conseil par point (lecture seule), bilan automatique réglable, rapport de maintenance PDF A4 |
| Réglages | Langue (français, anglais), thème, couleur d'accent (ou couleur libre), export et import du thème en fichier, densité, taille du texte, animations ; rafraîchissement, durée de l'historique, journal CSV, seuils d'alerte ; Touch ID, notifications, ouverture à la connexion, mises à jour. Raccourcis ⌘1 à ⌘9 et ⌘, |
| Outils de maintenance | Cache DNS, Finder, Dock, vérification du SSD, Spotlight, programmes lancés au démarrage, désinstalleur |

## Créer un widget
Chaque widget est un petit fichier dans `src/web/widgets/`, chargé automatiquement. Voir [CONTRIBUTING.md](CONTRIBUTING.md) (en français et en anglais).

## Widget du bureau (expérimental)
Le code d'un widget WidgetKit est dans `app/widget/`. Signé « ad hoc », sans équipe Apple, macOS le trouve mais l'arrête dès son démarrage : il n'est donc construit que sur demande (`AUSPEX_WIDGET=1 ./build.sh`). Il faudrait le signer avec une équipe Apple (le compte gratuit dans Xcode suffit peut-être) pour qu'il s'affiche.

## Mises à jour
« Rechercher une mise à jour… » (menu Auspex) et, si l'option est active, une vérification par semaine sur les publications GitHub du projet. Rien n'est installé sans ton accord, et l'archive n'est acceptée que si sa signature Ed25519 correspond à la clé publique inscrite dans l'app. L'ancienne version part à la Corbeille. Une app compilée soi-même se met à jour avec `git pull` puis `./build.sh`.

## Tests
`python3 tests/run.py` : réglages, sécurité du serveur (jeton, hôte, origine, chemins), syntaxe JavaScript, widgets, absence de données personnelles. Lancés aussi par GitHub Actions à chaque push et pull request.

## Sécurité
Voir [SECURITY.md](SECURITY.md) : serveur limité à 127.0.0.1 avec jeton secret jamais servi par le réseau, Corbeille plutôt que suppression, commandes fixes, Touch ID.

## Limites
- La mémoire par appli vient de `ps` (approximative : une partie est partagée).
- Les watts sont mesurés côté câble, après le chargeur : un wattmètre placé avant le chargeur affiche davantage (pertes du chargeur).
- Un seul Auspex à la fois par Mac (port 8765).
- Données locales : historique et bilan dans `~/Library/Logs/Auspex`, réglages dans `~/Library/Application Support/Auspex`. Rien n'est envoyé ailleurs.

## Licence
MIT pour Auspex. Composants tiers : voir [THIRD_PARTY.md](THIRD_PARTY.md).
