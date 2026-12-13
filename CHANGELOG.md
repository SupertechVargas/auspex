# Journal des versions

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
