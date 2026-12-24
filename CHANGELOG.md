# Journal des versions

## 6.5.1 (24 décembre 2026)
- Mémoire : les Réglages affichent les seuils de swap réellement utilisés (4 et 8 Go sur un Mac de 8 Go, « automatique »), et un seuil choisi à la main est toujours respecté, même 2/6, avec un bouton « Revenir à automatique ».
- Le conseil de redémarrage apparaît à partir de la moitié du seuil « attention » (2 Go de swap sur 8 Go, au lieu de 1 Go fixe).

## 6.5 (21 décembre 2026)
- Bilan de santé : bouton « Nettoyer mon Mac », étape par étape, rien coché d'office, Corbeille et Touch ID, compteur et note mise à jour.
- Diagnostic : bouton « Que faire ? » sur chaque incident (explication, rapport, mémoire, quitter l'appli).
- Sécurité : Touch ID désormais exigé aussi par le serveur (actions signées par l'app) ; le jeton ne passe plus par l'environnement.
- Chiffres : Mémoire sans le cache de fichiers ; doublons sans liens physiques ni clones ; la purge n'est plus présentée comme de la mémoire libérée.
- Note de santé : seuils de swap adaptés aux Mac de 8 Go ; sauvegarde Time Machine de plus de 30 jours signalée.
- Stockage : modèles Ollama, cache Homebrew, sauvegardes iPhone (mesurées, jamais proposées).
- README : toutes les sorties réseau sont listées.

## 6.4 (20 décembre 2026)
- 7 nouveaux widgets détaillés pour la Vue d'ensemble (Personnaliser > ajouter) : Applications gourmandes, Cœurs en détail (charge et fréquence de chaque cœur), Santé du SSD (usure, réserve, To écrits, heures, erreurs), Batterie en détail (santé, cycles, Wh, puissance, chargeur), Réseau en détail (débits, latences, instabilité, pertes), Mémoire en détail (RAM, swap, pression, mémoire graphique, swap écrit) et Allumé depuis.
- Chiffres lus uniquement dans les mesures déjà présentes : aucun nouvel accès au Mac, aucune action possible depuis ces widgets.
- Revue de code et de sécurité (skills ECC) : aucun secret, aucune donnée personnelle, aucun `eval`, tous les noms venus du Mac sont échappés.

## 6.3 (15 décembre 2026)
- Doublons : analyse automatique en fond (chaque jour par défaut, réglable), à faible priorité et seulement quand Auspex n'est pas regardé. Les fichiers inchangés ne sont jamais relus (mémoire des empreintes). Seuls des fichiers identiques octet pour octet sont proposés, une copie est toujours gardée, tout part à la Corbeille.
- Taille minimale d'un doublon réglable (100 Ko, 1 Mo, 10 Mo, 100 Mo) dans Réglages.
- Photos : la photothèque n'est jamais touchée ; Auspex renvoie vers l'outil Doublons de l'app Photos.
- Énergie : une phrase simple dit quelle appli pèse le plus (part en %) et quoi faire.

## 6.2 (15 décembre 2026)
- Batterie : la « capacité maximale » affichée est maintenant celle de Réglages Système (elle restait bloquée à 100 % sur certains Mac).

## 6.1 (15 décembre 2026)
Retour au but premier : le stockage et la mémoire.

- Stockage : un seul bouton « Analyser » et une seule liste triée par taille (installateurs, caches, vidéos de fond d'écran, gros fichiers dès 100 Mo, doublons). Rien n'est coché d'office, tout part à la Corbeille après confirmation.
- Espace libre mesuré avant et après le vidage de la Corbeille.
- Mémoire par appli juste : la mémoire compressée est comptée, comme dans le Moniteur d'activité.
- Auspex dit ce que macOS l'empêche de lire, et ouvre le réglage si tu veux l'autoriser.

## 6.0 (13 décembre 2026)
Une nouvelle apparence, plus proche d'une appli Mac.

**Apparence**
- Couleurs système de macOS partout (bleu, vert, orange, rouge, violet), en clair comme en sombre, toutes regroupées dans un seul fichier (`tokens.css`).
- Barre latérale translucide par défaut, icônes dans de petits carrés de couleur, listes groupées, gros chiffres sur la vue d'ensemble et les widgets.
- Accent « Comme le Mac » qui suit la couleur choisie dans les Réglages Système ; les anciens accents sont repris automatiquement.
- Respect de « Réduire la transparence » et « Réduire les animations ».
- Lisibilité vérifiée : contraste au moins 4,5:1 sur toutes les pages, en clair et en sombre.

**Trois affichages au choix** (Réglages > Apparence > Affichage)
- Auspex : l'affichage par défaut.
- Verre : onglets en pilule en haut, tout en tuiles translucides.
- Tableau : à la Moniteur d'activité, avec des tableaux triables (applis, processus, énergie, réseau, connexions, dossiers, démarrage) et un panneau d'actions sous la ligne choisie.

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
