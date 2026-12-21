# Sécurité d'Auspex

Auspex peut déplacer des fichiers à la Corbeille, fermer des applis et lancer quelques outils système. Voici comment ces pouvoirs sont protégés.

## Le serveur local
- Il n'écoute que sur `127.0.0.1` (jamais sur le réseau). L'en-tête `Host` est vérifié contre le « DNS rebinding ».
- Chaque lancement tire un **jeton aléatoire de 32 octets**. Toutes les lectures (`/api/…`, `/stream`) et toutes les actions l'exigent.
- Seule exception : `/api/widget`, lecture seule, pour le widget du bureau que macOS isole et qui ne peut pas recevoir le jeton. Il ne donne que des chiffres que tout programme du Mac peut déjà lire (températures, mémoire, espace libre, consommation, batterie, nombre d'alertes) : ni nom de fichier, ni appli, ni réseau, ni action possible. Il n'envoie pas d'en-tête CORS, donc un site web ne peut pas en lire la réponse.
- `/api/hello` (public) sert à l'app à vérifier, **avant de lui confier le jeton**, que le programme qui répond sur le port 8765 est bien son serveur : l'app envoie un nombre tiré au hasard, le serveur répond son HMAC-SHA256 calculé avec le jeton. Un autre programme installé sur ce port ne reçoit donc jamais le jeton.
- Le jeton n'est **jamais servi par HTTP** : l'app le transmet à sa page par un script injecté, et au serveur par une variable d'environnement. En mode navigateur (`start.command`), il est dans la partie `#t=…` de l'adresse, qui n'est jamais envoyée au réseau, puis effacé de la barre d'adresse.
  Conséquence : ni un site web ouvert dans ton navigateur, ni un autre compte utilisateur du même Mac ne peut lire tes données (hors les chiffres de `/api/widget`) ou agir.
- Les actions (POST) vérifient aussi l'origine. La page est servie avec une politique CSP stricte (aucun script externe ou en ligne) et ne peut pas être affichée dans un cadre.
- La fenêtre de l'app n'affiche que l'interface locale : tout autre lien s'ouvre dans le navigateur.

## Les actions
- Le navigateur n'envoie que des **identifiants**, jamais des chemins : les chemins restent côté serveur et sont revérifiés juste avant l'action (sous le dossier personnel, pas de lien symbolique, pas de dossier système).
- Tout part à la **Corbeille** (récupérable). Le seul geste définitif, « Vider la Corbeille », demande une confirmation tapée.
- Les commandes système sont **fixes** : aucune donnée venue de la page n'entre dans une commande. Celles qui exigent les droits administrateur passent par la fenêtre de mot de passe de macOS ; Auspex ne voit pas le mot de passe et ne garde aucun droit.
- Le désinstalleur n'accepte que des identifiants d'appli bien formés et ne cherche que des noms exacts.

## Touch ID
- Lancé par l'app, le serveur exige pour chaque action sensible une signature faite par l'app après Touch ID (liée au chemin, au contenu et à l'heure, utilisable une fois). Jeton et clé passent par l'entrée standard, pas par l'environnement. Lancé depuis le Terminal (`start.command`), il n'y a pas de Touch ID : seul le jeton est exigé.
- Avec « Verrouiller avec Touch ID » (activé par défaut), l'ouverture de la fenêtre et chaque action qui modifie le Mac demandent Touch ID (ou le mot de passe de session). Une confirmation vaut 30 secondes.
- Auspex se reverrouille quand tu fermes la fenêtre, verrouilles l'écran ou mets le Mac en veille.
- Limite honnête : ce verrou protège contre quelqu'un qui utiliserait ton Mac déverrouillé. Il ne protège pas contre un programme malveillant qui tournerait déjà sous ton compte : celui-là pourrait de toute façon toucher à tes fichiers directement.

## Les binaires
- `bin/macmon` n'est lancé que s'il t'appartient, n'est modifiable par personne d'autre et correspond à l'empreinte SHA-256 de `bin/SHA256SUMS`.
- Les journaux CSV (une mesure par seconde) sont créés avec des droits « lecture par toi seul » et effacés après 14 jours.

## Signaler une faille
Ouvre une « issue » privée (Security advisory) sur GitHub plutôt qu'une issue publique.
