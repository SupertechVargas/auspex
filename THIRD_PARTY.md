# Composants tiers

| Composant | Licence | Dans le dépôt ? | Dans l'app compilée ? |
|---|---|---|---|
| [macmon](https://github.com/vladkens/macmon) v0.12.2 | MIT (texte : `third_party/macmon/LICENSE`) | Non : téléchargé par `scripts/get-macmon.sh`, empreinte SHA-256 vérifiée | Oui, avec sa licence (`bin/macmon-LICENSE`) |
| [smartmontools](https://www.smartmontools.org) (`smartctl`) | GPL-2.0 | Non | Non. Facultatif : si l'utilisateur place lui-même `smartctl` dans `bin/`, Auspex l'utilise comme programme séparé |

Auspex n'utilise aucune bibliothèque Python ou JavaScript externe : uniquement la bibliothèque standard de Python 3.9 (fournie avec macOS) et les frameworks d'Apple.
