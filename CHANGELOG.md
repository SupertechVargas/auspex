# Journal des versions

## 5.1 (13 décembre 2026)
Entretien de fond, et Auspex qui se fait oublier.

**Disque**
- Dossiers qui grossissent : une mesure par jour des dossiers qui comptent, alerte si l'un prend plus de 1 Go en une semaine.
- Nettoyage sans risque en un clic : caches d'applis fermées, journaux, caches de téléchargement des outils, installateurs déjà utilisés. Tout part à la Corbeille, avec Touch ID.
- Nettoyage automatique (désactivé par défaut) tous les 7, 14 ou 30 jours, avec un compte rendu.
- « Ce que macOS occupe lui-même » : chaque volume du système expliqué, et l'alerte quand le dossier de démarrage garde d'anciennes mises à jour.

**Mémoire**
- « Ce qui prend de la mémoire pour rien » : applis qui grossissent sans redescendre, programmes de fond avec leur poids et un bouton « Ne plus lancer » (réversible), conseil de redémarrage quand le Mac tourne depuis longtemps avec du swap.

**Auspex plus léger**
- Fenêtre fermée, le moteur ralentit tout seul (capteurs toutes les 5 s, réseau 10 s, ports 15 s, disque 30 s, icône 10 s) et repart dès que tu ouvres la fenêtre. Mesuré : 0,5 % d'un cœur au lieu de 1,95 %.
- Le journal CSV est écrit une fois par minute au lieu d'une fois par seconde, pour ménager le SSD.
- Panneau « Ce que coûte Auspex » dans les Réglages, et test de budget (`tests/budget.py`).

## 5.0 (13 décembre 2026)
Grande mise à jour d'entretien.

**Nouveau**
- Mises à jour des applis : Auspex compare ta version à la dernière publiée par l'éditeur et ouvre l'appli pour la mettre à jour.
- Restes d'applis déjà supprimées : dossiers oubliés dans la bibliothèque, rien coché d'office, tout part à la Corbeille.
- Contrôle anti-logiciels malveillants : version de XProtect, signature de chaque programme lancé automatiquement, extensions de navigateur.
- À qui parlent tes applis : connexions ouvertes appli par appli, avec le nom du serveur.
- Carte du stockage en anneau, à ouvrir dossier par dossier.
- iCloud : place prise sur le Mac par iCloud Drive, et bouton pour la libérer (les fichiers restent dans iCloud).
- Santé du SSD lue directement dans son contrôleur, sans outil externe ni mot de passe.
- iPhone ou iPad branché : nom, modèle, charge et santé de sa batterie.
- Ports USB-C en direct (puissance, tension, courant), nommés « du fond » ou « de devant ».
- Rappel d'entretien hebdomadaire avec la note et le geste le plus utile.
- Boutons « Ouvrir le coupe-feu » et « Ouvrir Time Machine » dans le bilan.

**Corrigé**
- Vider la Corbeille attend la réponse à la demande d'autorisation de macOS au lieu d'échouer la première fois.
- Batterie : le chiffre principal est le même que dans Réglages Système ; la mesure brute reste en détail.
- Le texte des programmes lancés au démarrage disait « lecture seule » alors qu'on peut les désactiver.

**Sécurité**
- L'app vérifie que le serveur est bien le sien (défi HMAC) avant de lui confier sa clé d'accès.
- Touch ID aussi pour l'export de l'historique et l'arrêt d'Auspex ; un test vérifie que chaque action qui modifie le Mac le demande.

## 4.0 (12 décembre 2026)
Première version publique : tableau de bord en widgets, thèmes, français et anglais, mises à jour signées.
