/* Auspex — traduction anglaise de l'interface.
 *
 * L'interface est écrite en français. En anglais, chaque texte affiché est cherché dans EN (texte exact)
 * puis dans PATTERNS (textes avec une valeur variable). Ce qui n'est pas trouvé reste en français :
 * pour compléter la traduction, ajoute simplement une ligne ici (voir CONTRIBUTING.md).
 */
"use strict";
(() => {
  const EN = {
    // navigation et cadre
    "Sections": "Sections", "Vue d'ensemble": "Overview", "Mémoire et applis": "Memory and apps", "Stockage": "Storage",
    "Réseau": "Network", "Énergie et capteurs": "Energy and sensors", "Alimentation et ports": "Power and ports",
    "Historique": "History", "Diagnostic": "Diagnostics", "Bilan de santé": "Health check", "Outils de maintenance": "Maintenance tools",
    "Réglages": "Settings", "connexion…": "connecting…", "Ouvrir le journal": "Open the log", "Arrêter Auspex": "Stop Auspex",
    "Quitter Auspex": "Quit Auspex", "en direct": "live", "plus de mesures": "no more readings", "capteurs en relance": "sensors restarting",
    "serveur arrêté": "server stopped", "accès refusé": "access denied", "Tout est normal": "All good",
    "Affiche le journal CSV du jour dans le Finder (une ligne par seconde, ouvrable dans Numbers ou Excel)": "Shows today's CSV log in the Finder (one line per second, opens in Numbers or Excel)",
    "Arrête le serveur Auspex et macmon": "Stops the Auspex server and macmon",
    // mémoire
    "Pression mémoire": "Memory pressure",
    "La pression mémoire est l'indicateur fiable. Une RAM « pleine » est normale sur Mac : macOS s'en sert comme cache.": "Memory pressure is the reliable indicator. \"Full\" RAM is normal on a Mac: macOS uses it as a cache.",
    "RAM utilisée": "RAM in use", "Go sur": "GB of", "Swap (RAM débordée sur le SSD)": "Swap (RAM spilled onto the SSD)",
    "Mémoire tenue par le GPU": "Memory held by the GPU", "Go (réservé": "GB (reserved",
    "Pas de VRAM séparée sur puce Apple : le GPU puise dans la même RAM.": "No separate VRAM on Apple chips: the GPU draws from the same RAM.",
    "Applis ouvertes": "Open apps", "Actualiser": "Refresh",
    "Le seul moyen réel de libérer de la RAM : fermer ce qui en prend. « Quitter » laisse l'appli te demander d'enregistrer, comme depuis le Dock.": "The only real way to free RAM: close what uses it. \"Quit\" lets the app ask you to save, just like from the Dock.",
    "Chargement…": "Loading…", "Vider le cache disque (purge)": "Clear the disk cache (purge)", "Purger…": "Purge…",
    "Rend tout de suite disponible la mémoire que macOS utilise comme cache de fichiers (": "Immediately frees the memory macOS uses as a file cache (",
    "en ce moment). Ça ne ferme rien et ne libère pas la mémoire des applis : macOS reremplit ce cache dès que tu ouvres des fichiers, et les premières ouvertures seront un peu plus lentes. Utile surtout avant un gros jeu ou un export. macOS demande ton mot de passe à chaque fois.": "right now). It closes nothing and does not free app memory: macOS refills this cache as soon as you open files, and the first openings will be a bit slower. Mostly useful before a big game or an export. macOS asks for your password every time.",
    "Processus les plus gourmands": "Heaviest processes", "Ouvrir le Moniteur d'activité": "Open Activity Monitor",
    "Pression normale": "Normal pressure", "Pression élevée": "High pressure", "Pression critique": "Critical pressure",
    "Forcer à quitter": "Force quit", "Quitter": "Quit", "Vider le cache disque ?": "Clear the disk cache?", "En attente du mot de passe…": "Waiting for the password…",
    "Regarde la pression mémoire : c'est elle qui compte, et elle bouge peu.": "Watch memory pressure: that's what counts, and it barely moves.",
    "au repos": "idle", "pas chargé": "not loaded", "en cours": "running",
    // stockage
    "Occupation du SSD": "SSD usage", "Go libres sur": "GB free of", "Go": "GB",
    "Volume de données de macOS. Le chiffre bouge en direct quand tu libères de la place.": "macOS data volume. The number updates live as you free up space.",
    "Lecture": "Read", "Écriture": "Write", "Santé du SSD": "SSD health", "Analyser le stockage": "Analyze storage",
    "Réglages Stockage de macOS": "macOS Storage settings", "Doublons et fichiers oubliés": "Duplicates and forgotten files", "Chercher": "Search",
    "Dans Bureau, Documents, Téléchargements, Films, Musique et Images. Deux fichiers ne sont « doublons » que s'ils sont identiques octet pour octet. Une copie de chaque fichier est toujours gardée (la plus ancienne est cochée « à garder »). Les fichiers iCloud non téléchargés ne sont pas touchés.": "In Desktop, Documents, Downloads, Movies, Music and Pictures. Two files are only \"duplicates\" if they are identical byte for byte. One copy of each file is always kept (the oldest is marked \"keep\"). iCloud files that are not downloaded are left alone.",
    "Corbeille": "Trash",
    "Ce qu'Auspex jette arrive ici : rien n'est perdu tant qu'elle n'est pas vidée (clic droit → Remettre dans le Finder). La place ne se libère vraiment qu'au vidage.": "What Auspex throws away lands here: nothing is lost until it is emptied (right-click → Put Back in the Finder). Space is only really freed when you empty it.",
    "Vider la Corbeille…": "Empty Trash…", "Vider la Corbeille ?": "Empty the Trash?", "Vider définitivement": "Empty permanently",
    "Tout désélectionner": "Deselect all", "Tout sélectionner": "Select all", "Mettre à la Corbeille": "Move to Trash",
    "Analyse en cours…": "Analyzing…", "Relancer l'analyse": "Analyze again", "Échec SMART": "SMART failure", "Non mesurée (smartctl absent)": "Not measured (smartctl missing)",
    // réseau
    "Chaîne réseau Mac, box, Internet": "Network chain: Mac, router, Internet", "Latence": "Latency", "Box": "Router", "Internet": "Internet",
    "ms · pertes": "ms · loss", "% · gigue": "% · jitter", "Débit": "Throughput", "Reçu": "Received", "Envoyé": "Sent", "Test de débit": "Speed test",
    "Télécharge 25 Mo depuis Cloudflare pour mesurer ta vitesse réelle. Ne se lance que quand tu cliques.": "Downloads 25 MB from Cloudflare to measure your real speed. Only runs when you click.",
    "Lancer le test": "Run the test", "Relancer le test": "Run again", "Réglages Réseau de macOS": "macOS Network settings", "pas de réponse": "no answer",
    "Le Mac n'est connecté à aucun réseau : vérifie le Wi-Fi ou le câble.": "The Mac is not connected to any network: check Wi-Fi or the cable.",
    "La box répond mais pas Internet : le souci vient de la box ou du fournisseur, pas du Mac.": "The router answers but the Internet doesn't: the problem is the router or the provider, not the Mac.",
    "Ni la box ni Internet ne répondent : Wi-Fi, câble ou box.": "Neither the router nor the Internet answers: Wi-Fi, cable or router.",
    "Internet répond. La box ne répond pas au ping, ce qui est courant (filtrage) et sans gravité.": "The Internet answers. The router doesn't answer ping, which is common (filtering) and harmless.",
    "Tout répond : le Mac, la box et Internet.": "Everything answers: the Mac, the router and the Internet.",
    // énergie
    "Consommation de la puce": "Chip power", "Batterie": "Battery", "Entrée du Mac (câble)": "Mac input (cable)", "Entrée du Mac": "Mac input", "Machine": "Machine",
    "Réglages Batterie": "Battery settings", "Ventilateur": "Fan", "SSD (SMART)": "SSD (SMART)", "Puce (total)": "Chip (total)",
    "Au repos, une puce M2 consomme moins d'un demi-watt : c'est normal. Lance une vidéo ou un jeu et les barres montent.": "At rest an M2 chip draws under half a watt: that's normal. Play a video or a game and the bars go up.",
    "En charge.": "Charging.", "Branché, charge en pause (macOS gère la charge optimisée).": "Plugged in, charging paused (macOS manages optimized charging).",
    "Sur batterie.": "On battery.", "À l'arrêt : le Mac est assez frais pour s'en passer.": "Stopped: the Mac is cool enough to do without it.",
    "Verdict SMART": "SMART verdict", "Données écrites": "Data written", "Heures d'allumage": "Power-on hours", "Erreurs média": "Media errors",
    "D'où vient l'énergie, où elle va": "Where the energy comes from and where it goes", "Flux d'énergie : chargeur, Mac, machine, batterie": "Energy flow: charger, Mac, machine, battery",
    "Mesures toutes les secondes. « Entrée » : ce que le Mac tire du chargeur. « Machine » : écran, puce, SSD, Wi-Fi… La différence part dans la batterie (ou en sort quand tu es débranché). Ces watts sont mesurés côté câble, après le chargeur : un wattmètre ou une batterie externe branchés avant le chargeur affichent plus, à cause des pertes du chargeur (estimées ici à 13 %).": "Measured every second. \"Input\": what the Mac draws from the charger. \"Machine\": display, chip, SSD, Wi-Fi… The difference goes into the battery (or comes out of it when unplugged). These watts are measured on the cable side, after the charger: a wattmeter or power bank placed before the charger shows more because of charger losses (estimated here at 13%).",
    "Santé de la batterie": "Battery health", "Capacité réelle": "Actual capacity", "Cycles": "Cycles", "Tension": "Voltage", "Courant": "Current",
    "Temps restant": "Time left", "Chargeur": "Charger", "Ports": "Ports", "mis à jour toutes les 3 s": "updated every 3 s", "Appareils USB branchés": "Connected USB devices",
    "en charge": "charging", "charge en pause": "charging paused", "fournit l'énergie": "supplies power", "Branché, charge en pause": "Plugged in, charging paused",
    "En bon état : Apple considère une batterie usée sous 80 %.": "In good shape: Apple considers a battery worn below 80%.",
    "Usure avancée : Apple recommande un remplacement sous 80 %.": "Heavily worn: Apple recommends a replacement below 80%.",
    "appareil branché": "device connected",
    // historique
    "Période": "Period", "7 jours": "7 days", "30 jours": "30 days", "Exporter en CSV": "Export as CSV", "Températures": "Temperatures",
    "processeur (moyenne)": "processor (average)", "pointes": "peaks", "GPU": "GPU", "Mémoire": "Memory", "pression (%)": "pressure (%)",
    "swap (Go ×10)": "swap (GB ×10)", "Consommation": "Power draw", "machine (W)": "machine (W)", "entrée câble (W)": "cable input (W)",
    "charge (%)": "charge (%)", "latence (ms)": "latency (ms)", "pertes (%)": "loss (%)", "espace libre (Go)": "free space (GB)",
    "Usure de la batterie": "Battery wear", "Redémarrages": "Restarts", "Coupures réseau": "Network outages",
    "Horodatées à la seconde : utiles face à ton fournisseur. « Box » = le Mac ne joint plus la box ; « Internet » = la box répond mais Internet non.": "Timestamped to the second: handy when talking to your provider. \"Router\" = the Mac can't reach the router; \"Internet\" = the router answers but the Internet doesn't.",
    "Pas encore de données sur cette période.": "No data for this period yet.", "L'historique commence : reviens dans quelques minutes.": "History is just starting: come back in a few minutes.",
    "CPU moyenne": "CPU average", "CPU pointe": "CPU peak", "Entrée câble": "Cable input", "en attente de données": "waiting for data",
    "Démarrage (début du journal)": "Startup (start of log)", "Démarrage normal": "Normal startup", "Redémarrage après une panique du noyau": "Restart after a kernel panic",
    "Redémarrage imprévu": "Unexpected restart", "Wi-Fi coupé": "Wi-Fi down", "Box injoignable": "Router unreachable", "Internet coupé (box OK)": "Internet down (router OK)",
    // diagnostic
    "Ce qui consomme l'énergie": "What uses energy",
    "Relevé toutes les 2 minutes par Auspex (colonne « Énergie » du Moniteur d'activité), moyenne sur la période. Un processus qui reste en tête fait chauffer le Mac et vide la batterie.": "Sampled every 2 minutes by Auspex (the \"Energy\" column in Activity Monitor), averaged over the period. A process that stays on top heats the Mac and drains the battery.",
    "Signalés par macOS (30 jours)": "Reported by macOS (30 days)",
    "macOS écrit un rapport quand un processus monopolise le processeur ou écrit énormément sur le SSD.": "macOS writes a report when a process hogs the processor or writes a huge amount to the SSD.",
    "Plantages et incidents (30 jours)": "Crashes and incidents (30 days)", "Mémoire saturée": "Memory exhausted", "Erreurs internes": "Internal errors", "Écritures SSD": "SSD writes",
    "Plantages": "Crashes", "Paniques": "Panics", "Blocages": "Hangs", "Processeur": "Processor", "Réveils": "Wake-ups", "Tout": "All",
    // bilan
    "Note de santé": "Health score", "Pas encore de bilan": "No check yet",
    "Le bilan lit l'état du Mac, analyse le stockage et vérifie le SSD (environ 30 secondes). Il ne modifie rien.": "The check reads the Mac's state, analyzes storage and checks the SSD (about 30 seconds). It changes nothing.",
    "Lancer le bilan": "Run the check", "Rapport de maintenance (PDF)": "Maintenance report (PDF)", "Détail": "Details", "Lance un bilan pour voir chaque point.": "Run a check to see every item.",
    "Ce qu'Auspex a fait (30 jours)": "What Auspex did (30 days)", "Aucune action enregistrée.": "No action recorded.", "sur 100": "out of 100",
    "Rapport impossible : serveur injoignable.": "Report failed: server unreachable.", "pas encore d'historique": "no history yet", "Projection 80 %": "80% projection",
    "Température CPU maximale": "Max CPU temperature", "Swap maximal (7 j)": "Max swap (7 d)", "Espace libre minimal (7 j)": "Min free space (7 d)",
    "Redémarrages imprévus": "Unexpected restarts", "Paniques du noyau": "Kernel panics", "Plantages d'applis": "App crashes",
    "Processus signalés par macOS": "Processes reported by macOS", "Plus gourmands en énergie (7 j)": "Most energy-hungry (7 d)", "pas encore de relevés": "no readings yet",
    "Le rapport n'a pas pu être enregistré.": "The report could not be saved.", "Très bon": "Very good", "Bon": "Good", "À surveiller": "Keep an eye on it", "À traiter": "Needs attention",
    // réglages
    "Apparence": "Appearance", "Thème": "Theme", "Auto": "Auto", "Clair": "Light", "Sombre": "Dark", "Couleur d'accent": "Accent color",
    "Densité": "Density", "Confort": "Comfortable", "Compacte": "Compact", "Taille du texte": "Text size", "Animations": "Animations",
    "Jauges et graphiques animés. Les couper économise un peu de batterie.": "Animated gauges and charts. Turning them off saves a little battery.",
    "Contraste renforcé": "Increased contrast", "Textes secondaires plus foncés, bordures plus nettes.": "Darker secondary text, sharper borders.",
    "Barre latérale translucide": "Translucent sidebar", "Laisse deviner le fond de la fenêtre.": "Lets the window background show through.",
    "Partager le thème": "Share the theme", "Un petit fichier .json avec ces choix d'apparence, à envoyer ou à réimporter.": "A small .json file with these appearance choices, to send or re-import.",
    "Nom du thème": "Theme name", "Exporter": "Export", "Importer": "Import", "Langue": "Language", "Français": "Français", "English": "English",
    "La page se recharge pour changer de langue.": "The page reloads to switch language.",
    "Mesures et historique": "Readings and history", "Rafraîchissement": "Refresh rate", "Plus lent = moins de processeur et de batterie.": "Slower = less processor and battery.",
    "Serveur testé pour Internet": "Server tested for Internet", "Garder l'historique": "Keep history", "Environ 0,5 Mo par jour.": "About 0.5 MB per day.",
    "Journal CSV seconde par seconde": "Second-by-second CSV log", "Environ 13 Mo par jour. Utile pour un tableur, inutile sinon.": "About 13 MB per day. Useful for a spreadsheet, pointless otherwise.",
    "Aucun": "None", "Bilan de santé automatique": "Automatic health check", "Prévient si la note baisse de 10 points ou plus.": "Warns if the score drops by 10 points or more.",
    "Jamais": "Never", "Alertes": "Alerts", "Deux seuils par mesure : attention (orange) puis critique (rouge).": "Two thresholds per reading: warning (orange) then critical (red).",
    "attention": "warning", "critique": "critical",
    "Notifications de macOS": "macOS notifications", "Seulement si l'alerte dure, au plus une toutes les 15 min.": "Only if the alert lasts, at most one every 15 min.",
    "Sécurité et démarrage": "Security and startup", "Verrouiller avec Touch ID": "Lock with Touch ID",
    "À l'ouverture et avant chaque action qui modifie le Mac. Le couper demande Touch ID.": "On opening and before every action that changes the Mac. Turning it off requires Touch ID.",
    "Ouvrir Auspex à la connexion": "Open Auspex at login", "Rechercher les mises à jour": "Check for updates",
    "Une fois par semaine sur GitHub. Rien n'est installé sans ton accord, et seule une mise à jour signée par le projet est acceptée.": "Once a week on GitHub. Nothing is installed without your OK, and only an update signed by the project is accepted.",
    "Version": "Version", "Rechercher maintenant": "Check now", "Raccourcis clavier": "Keyboard shortcuts",
    "Réglages modifiés : Auspex redémarre ses mesures pour les appliquer (2 s).": "Settings changed: Auspex restarts its readings to apply them (2 s).",
    "Annuler": "Cancel", "Enregistrer et appliquer": "Save and apply", "Tout réinitialiser…": "Reset everything…", "Tout réinitialiser ?": "Reset everything?",
    "Température processeur": "Processor temperature", "Température GPU": "GPU temperature", "Température SSD": "SSD temperature", "SSD rempli": "SSD full",
    "Latence Internet": "Internet latency", "Pertes Internet": "Internet loss", "Couleur personnalisée": "Custom color", "Couleur d'accent personnalisée": "Custom accent color",
    "Thème enregistré.": "Theme saved.", "Ce fichier n'est pas un thème Auspex lisible.": "This file is not a readable Auspex theme.",
    "Ce fichier n'est pas un thème Auspex.": "This file is not an Auspex theme.", "Fichier trop gros pour un thème.": "File too large for a theme.",
    "Réglages enregistrés. Les mesures redémarrent…": "Settings saved. Readings are restarting…",
    "Réglages enregistrés : ils s'appliqueront au prochain lancement d'Auspex.": "Settings saved: they will apply the next time Auspex starts.",
    "Réglages d'origine rétablis.": "Default settings restored.", "Recharger la page": "Reload the page", "Fermer une fenêtre de dialogue": "Close a dialog",
    // outils
    "Des actions directes, chacune avec son résultat mesuré. Celles marquées d'un cadenas demandent ton mot de passe dans une fenêtre de macOS : Auspex ne le voit jamais et ne garde aucun droit ensuite.": "Direct actions, each with a measured result. Those marked with a padlock ask for your password in a macOS window: Auspex never sees it and keeps no rights afterwards.",
    "Désinstaller une appli": "Uninstall an app",
    "Choisis une appli : Auspex retrouve aussi ce qu'elle a laissé dans ta bibliothèque (réglages, caches, données). Tout part à la Corbeille, donc rien n'est perdu tant qu'elle n'est pas vidée. Les applis d'Apple ne sont pas proposées.": "Pick an app: Auspex also finds what it left in your Library (settings, caches, data). Everything goes to the Trash, so nothing is lost until it is emptied. Apple apps are not offered.",
    "← Choisis une appli pour voir ce qu'elle occupe.": "← Pick an app to see what it takes up.", "Lancés automatiquement": "Launched automatically", "Réglages Ouverture": "Login Items settings",
    "Programmes que macOS lance tout seul (à l'ouverture de session, à heure fixe…). Lecture seule : pour en couper un, utilise Réglages Système → Général → Ouverture et éléments en arrière-plan.": "Programs macOS starts on its own (at login, on a schedule…). Read-only: to turn one off, use System Settings → General → Login Items & Extensions.",
    "Et les autres « optimisations » qu'on trouve sur Internet ?": "What about the other \"optimizations\" found online?", "Scripts de maintenance périodique": "Periodic maintenance scripts",
    ") : ils n'existent plus sur ton macOS, le système fait ce travail tout seul.": "): they no longer exist on your macOS, the system does this work on its own.",
    "Réparer les permissions": "Repair permissions", ": supprimé par Apple depuis 2015, le système est verrouillé en lecture seule.": ": removed by Apple in 2015, the system is locked read-only.",
    "Vider les caches": "Clear caches", ": c'est dans la page Stockage, avec passage par la Corbeille.": ": it's on the Storage page, through the Trash.",
    "Rend disponible la mémoire que macOS utilise comme cache de fichiers. Ne ferme aucune appli. Utile avant un gros jeu ou un export.": "Frees the memory macOS uses as a file cache. Closes no app. Useful before a big game or an export.",
    "Instantané. Résultat : mémoire libre avant → après.": "Instant. Result: free memory before → after.", "Vider le cache DNS": "Flush the DNS cache",
    "Oublie les adresses de sites mémorisées. À faire quand un site ne s'ouvre plus alors qu'Internet marche, ou après un changement de box.": "Forgets remembered website addresses. Do it when a site won't open although the Internet works, or after changing routers.",
    "Instantané. Résultat : temps de résolution d'un site.": "Instant. Result: time to resolve a site.", "Vérifier le SSD": "Check the SSD",
    "Contrôle le système de fichiers (APFS) du SSD en lecture seule, comme S.O.S. dans Utilitaire de disque, sans rien modifier.": "Checks the SSD's file system (APFS) read-only, like First Aid in Disk Utility, without changing anything.",
    "Environ 15 s. Résultat : verdict et remarques.": "About 15 s. Result: verdict and notes.", "Relancer le Finder": "Restart the Finder",
    "Quand le Finder ne répond plus, que le bureau ou une fenêtre est figé. Les fenêtres du Finder se rouvrent.": "When the Finder stops responding or the desktop or a window is frozen. Finder windows reopen.",
    "2 s. Aucune donnée perdue.": "2 s. No data lost.", "Relancer le Dock": "Restart the Dock",
    "Quand le Dock, Mission Control ou le changement d'appli (⌘⇥) se bloque.": "When the Dock, Mission Control or app switching (⌘⇥) gets stuck.",
    "Reconstruire l'index Spotlight": "Rebuild the Spotlight index",
    "Quand la recherche Spotlight ne trouve plus des fichiers qui existent. Efface l'index et le refait entièrement.": "When Spotlight can no longer find files that exist. Erases the index and rebuilds it completely.",
    "De 30 min à quelques heures en arrière-plan : le Mac chauffe un peu pendant ce temps.": "From 30 min to a few hours in the background: the Mac warms up a bit meanwhile.",
    "Mot de passe demandé": "Password required", "Sans mot de passe": "No password", "Mot de passe…": "Password…", "En cours…": "Running…",
    // batterie et fluidité
    "Batterie et fluidité": "Battery and smoothness", "Libérer la mémoire": "Free up memory", "Fermer": "Close", "OK": "OK", "Résultat": "Result",
    "Coche au moins une appli ou la purge.": "Tick at least one app or the purge.", "Libération en cours…": "Freeing…", "Aucune appli fermée.": "No app closed.",
    "Réglage non lisible sur ce Mac.": "Setting not readable on this Mac.",
    "Aucune : la batterie se charge à 100 %. Une limite à 80 % la ménage si le Mac reste souvent branché.": "None: the battery charges to 100%. An 80% limit spares it if the Mac often stays plugged in.",
    "Applis lourdes en arrière-plan": "Heavy apps in the background", "Économie d'énergie sur batterie": "Low Power Mode on battery",
    "Économie d'énergie sur secteur": "Low Power Mode on power adapter", "Limite de charge": "Charge limit",
    "Processeur un peu bridé, autonomie plus longue.": "Slightly throttled processor, longer battery life.", "Mémoire libre en plus": "Extra free memory",
    "Pression avant": "Pressure before", "Pression après": "Pressure after",
    "Vider aussi le cache disque (purge)": "Also clear the disk cache (purge)", "Demande ton mot de passe dans une fenêtre de macOS.": "Asks for your password in a macOS window.",
    "Rien n'est coché d'office. L'appli se ferme normalement : elle peut demander d'enregistrer.": "Nothing is ticked by default. The app quits normally: it may ask you to save.",
    "Aucune appli de plus de 300 Mo en arrière-plan : rien à fermer.": "No app over 300 MB in the background: nothing to close.",
    // demandes Touch ID et accès
    "mettre des fichiers à la Corbeille": "move files to the Trash", "vider la Corbeille": "empty the Trash", "fermer une appli": "quit an app",
    "désinstaller une appli": "uninstall an app", "lancer un outil de maintenance": "run a maintenance tool", "vider le cache disque": "clear the disk cache",
    "fermer des applis et libérer de la mémoire": "quit apps and free memory", "changer le mode Économie d'énergie": "change Low Power Mode",
    "modifier les réglages d'Auspex": "change Auspex settings", "Action annulée : identité non confirmée.": "Action cancelled: identity not confirmed.",
    "Accès refusé : ouvre Auspex depuis son icône (ou relance start.command).": "Access denied: open Auspex from its icon (or run start.command again).",
    "Cette page n'a pas la clé d'accès d'Auspex. Ouvre Auspex depuis son icône, ou relance start.command.": "This page doesn't have Auspex's access key. Open Auspex from its icon, or run start.command again.",
    "Serveur injoignable.": "Server unreachable.", "Arrêter Auspex ?": "Stop Auspex?", "Arrêter": "Stop", "Auspex arrêté": "Auspex stopped",
    "Auspex est arrêté. Tu peux fermer cette fenêtre.": "Auspex is stopped. You can close this window.",
    "Le serveur et macmon s'arrêtent. Relance Auspex depuis son icône pour le rouvrir.": "The server and macmon stop. Start Auspex from its icon to reopen it.",
    "De quoi est faite ta mémoire": "What your memory is made of",
    "mis à jour toutes les 20 s": "updated every 20 s",
    "Applis qui grossissent": "Apps that keep growing",
    "surveillance sur 30 min": "watched over 30 min",
    "Une appli dont la mémoire monte sans jamais redescendre a souvent une fuite. La quitter puis la rouvrir rend toute cette mémoire.": "An app whose memory keeps rising and never comes down often has a leak. Quitting and reopening it gives all that memory back.",
    "Rien d'anormal pour l'instant (il faut une dizaine de minutes de recul).": "Nothing unusual so far (it needs about ten minutes of data).",
    "Fermer les applis endormies…": "Quit idle apps…",
    "Applis": "Apps",
    "Réservée par macOS": "Reserved by macOS",
    "Compressée": "Compressed",
    "Cache de fichiers": "File cache",
    "Autre": "Other",
    "Libre": "Free",
    "Comment ton SSD est découpé": "How your SSD is split up",
    "Où va la place dans tes dossiers": "Where the space goes in your folders",
    "d'après la dernière analyse": "from the last scan",
    "Les dossiers protégés par macOS (Mail, Messages, Photos, données des applis en bac à sable) ne sont pas comptés : les lire ferait apparaître des demandes d'autorisation.": "Folders protected by macOS (Mail, Messages, Photos, sandboxed app data) aren't counted: reading them would trigger permission prompts.",
    "Tes données et tes applis": "Your data and apps",
    "macOS (système)": "macOS (system)",
    "Démarrage (Preboot)": "Startup (Preboot)",
    "Récupération": "Recovery",
    "Mémoire virtuelle (swap)": "Virtual memory (swap)",
    "Mises à jour": "Updates",
    "Bureau": "Desktop",
    "Téléchargements": "Downloads",
    "Films": "Movies",
    "Musique": "Music",
    "Images": "Pictures",
    "Applications (perso)": "Applications (yours)",
    "Applications (toutes)": "Applications (all)",
    "Données des applis": "App data",
    "Caches": "Caches",
    "Journaux": "Logs",
    "Outils de développement": "Developer tools",
    "Énergie stockée quand elle est pleine": "Energy stored when full",
    "Charge restante": "Charge left",
    "État selon macOS": "Condition (macOS)",
    "Normal": "Normal",
    "Correct": "Fair",
    "Faible": "Poor",
    "Réparation recommandée": "Service recommended",
    "Wi-Fi": "Wi-Fi",
    "Bluetooth": "Bluetooth",
    "Écrans": "Displays",
    "Réglages d'énergie de macOS": "macOS energy settings",
    "Ouvrir les réglages Batterie": "Open Battery settings",
    "Lecture en cours…": "Reading…",
    "Qualité du signal": "Signal quality",
    "Signal / bruit": "Signal / noise",
    "Débit de la liaison": "Link rate",
    "Bande et canal": "Band and channel",
    "Norme": "Standard",
    "Sécurité": "Security",
    "État": "Status",
    "Pixels réels": "Actual pixels",
    "Affichage comme": "Looks like",
    "libre": "free",
    "Téléchargements oubliés (plus de 90 jours)": "Forgotten downloads (over 90 days)",
    "Fichiers de Téléchargements que tu n'as ni ouverts ni modifiés depuis 3 mois. À vérifier avant de jeter.": "Files in Downloads you haven't opened or changed for 3 months. Check before throwing away.",
    "Anciennes captures d'écran (plus de 30 jours)": "Old screenshots (over 30 days)",
    "Captures et enregistrements d'écran restés sur le Bureau.": "Screenshots and screen recordings left on the Desktop.",
    "Applis peu utilisées (plus de 60 jours)": "Rarely used apps (over 60 days)",
    "Applis installées que tu n'ouvres plus. Le désinstalleur d'Auspex les enlève avec leurs fichiers cachés.": "Installed apps you no longer open. Auspex's uninstaller removes them along with their hidden files.",
    "occupé": "used",
    "débranché": "unplugged",
    "santé": "health",
    "Sur batterie : aucun chargeur branché.": "On battery: no charger connected.",
    "Aucun appareil USB branché. Branches-en un : il apparaît ici en quelques secondes.": "No USB device connected. Plug one in: it shows up here within seconds.",
    "Libérer de la mémoire": "Free up memory",
    "Pression": "Pressure",
    "Écriture sur le SSD": "Writing to the SSD",
    "Compression": "Compression",
    "Récupérable en fermant des applis": "Recoverable by quitting apps",
    "Que faire maintenant": "What to do now",
    "Comprendre ta mémoire": "Understanding your memory",
    "clique sur un sujet": "click a topic",
    "Ton Mac a 8 Go de mémoire vive (RAM) : c'est l'espace de travail rapide où vivent les applis ouvertes. Le SSD, lui, est le rangement : plus grand, mais bien plus lent.": "Your Mac has 8 GB of memory (RAM): the fast workspace where open apps live. The SSD is the storage: bigger, but much slower.",
    "La pression mémoire": "Memory pressure",
    "C'est le seul chiffre qui dit si ton Mac manque de mémoire. Elle mesure à quel point macOS doit se démener pour trouver de la place : compresser, puis écrire sur le SSD.": "It's the only number that tells whether your Mac is short of memory. It measures how hard macOS has to work to find room: compressing, then writing to the SSD.",
    "Vert : tout va bien, même si la RAM paraît pleine. Orange : le Mac compresse beaucoup, il tient mais peut ralentir par moments. Rouge : il écrit sur le SSD en continu, tout devient lent.": "Green: all is well, even if RAM looks full. Orange: the Mac compresses a lot; it copes but may slow down at times. Red: it writes to the SSD constantly and everything gets slow.",
    "Que faire : rien en vert. En orange ou en rouge, ferme l'appli qui prend le plus (souvent un navigateur avec beaucoup d'onglets).": "What to do: nothing when green. When orange or red, quit the app using the most (often a browser with many tabs).",
    "La RAM utilisée": "RAM used",
    "La quantité de mémoire occupée en ce moment. Sur un Mac, elle est presque toujours haute, et c'est voulu : de la mémoire libre est de la mémoire qui ne sert à rien.": "How much memory is in use right now. On a Mac it's almost always high, on purpose: free memory is memory doing nothing.",
    "macOS remplit la place libre avec des fichiers récents pour aller plus vite, et la rend dès qu'une appli en a besoin.": "macOS fills free space with recent files to be faster, and gives it back as soon as an app needs it.",
    "Que faire : ne pas s'y fier seule. Regarde la pression.": "What to do: don't rely on it alone. Look at the pressure.",
    "Les applis": "Apps",
    "La mémoire que les applis ont demandée pour travailler : pages web, documents ouverts, images, jeux. C'est la seule partie que tu peux vraiment récupérer.": "Memory apps asked for to do their work: web pages, open documents, images, games. It's the only part you can really get back.",
    "Que faire : fermer une appli rend toute sa part. Un navigateur garde chaque onglet en mémoire : fermer les onglets inutiles aide aussi.": "What to do: quitting an app gives back all of its share. A browser keeps every tab in memory: closing unused tabs helps too.",
    "Le cache de fichiers": "The file cache",
    "Des copies de fichiers que tu as ouverts récemment, gardées en mémoire pour les rouvrir instantanément.": "Copies of files you opened recently, kept in memory to reopen them instantly.",
    "Cette mémoire est disponible : macOS la reprend tout seul dès qu'une appli en a besoin, sans rien ralentir.": "This memory is available: macOS takes it back on its own when an app needs it, without slowing anything down.",
    "Que faire : rien. La « purge » la vide, mais elle se remplit à nouveau en quelques minutes.": "What to do: nothing. A \"purge\" empties it, but it fills up again within minutes.",
    "La mémoire compressée": "Compressed memory",
    "Quand la place manque, macOS compresse les données des applis en arrière-plan, comme un fichier zip, au lieu de les écrire sur le SSD. C'est très rapide.": "When room runs short, macOS compresses background apps' data, like a zip file, instead of writing it to the SSD. It's very fast.",
    "Un peu de compression est normal. Beaucoup (plus d'un quart de la RAM) veut dire que le Mac est à l'étroit.": "Some compression is normal. A lot (over a quarter of RAM) means the Mac is cramped.",
    "Que faire : si la compression grossit et que le Mac rame, ferme une grosse appli.": "What to do: if compression keeps growing and the Mac lags, quit a big app.",
    "La mémoire réservée par macOS": "Memory reserved by macOS",
    "La mémoire que le cœur de macOS et la puce graphique gardent pour eux. Elle ne peut jamais être déplacée ni compressée.": "Memory the core of macOS and the graphics chip keep for themselves. It can never be moved or compressed.",
    "Que faire : rien, c'est le prix de fonctionnement du système. Elle grimpe un peu avec un écran externe ou un jeu.": "What to do: nothing, it's the cost of running the system. It rises a little with an external display or a game.",
    "Le swap (mémoire sur le SSD)": "Swap (memory on the SSD)",
    "Le dernier recours : quand compresser ne suffit plus, macOS écrit des morceaux de mémoire sur le SSD et les relit plus tard. Le SSD est bien plus lent que la RAM.": "The last resort: when compressing isn't enough, macOS writes pieces of memory to the SSD and reads them back later. The SSD is much slower than RAM.",
    "Avoir un peu de swap n'est pas grave : ce qui compte, c'est l'activité. S'il en écrit sans arrêt, le Mac ralentit et le SSD s'use un peu plus.": "Having some swap isn't a problem: activity is what matters. If it keeps writing, the Mac slows down and the SSD wears a little more.",
    "Que faire : si l'écriture sur le SSD dure, ferme des applis. Un redémarrage remet le swap à zéro.": "What to do: if writing to the SSD keeps going, quit apps. A restart resets swap to zero.",
    "La mémoire graphique": "Graphics memory",
    "Sur une puce Apple, le processeur graphique n'a pas de mémoire à lui : il puise dans les mêmes 8 Go. Les jeux, la vidéo et les écrans externes en prennent une part.": "On Apple chips, the graphics processor has no memory of its own: it draws from the same 8 GB. Games, video and external displays take a share.",
    "Que faire : fermer un jeu ou une appli 3D rend cette mémoire.": "What to do: quitting a game or 3D app gives this memory back.",
    "Les fuites de mémoire": "Memory leaks",
    "Une appli qui a une fuite demande de la mémoire sans jamais la rendre : sa part grossit d'heure en heure, même si tu ne fais rien de plus.": "A leaking app asks for memory and never gives it back: its share grows hour after hour, even if you do nothing more.",
    "Que faire : la quitter et la rouvrir rend tout. Auspex les repère dans « Applis qui grossissent ».": "What to do: quitting and reopening it gives everything back. Auspex spots them in \"Apps that keep growing\".",
    "Pourquoi « nettoyer la RAM » sert peu": "Why \"cleaning RAM\" does little",
    "Les applis qui promettent de « libérer la RAM » vident surtout le cache de fichiers. Le chiffre baisse, mais macOS le remplit à nouveau aussitôt, et les fichiers se rouvrent plus lentement le temps qu'il se reconstitue.": "Apps that promise to \"free RAM\" mostly empty the file cache. The number drops, but macOS refills it right away, and files reopen more slowly until it's rebuilt.",
    "Que faire : le seul vrai gain vient de la fermeture des applis qui travaillent pour rien. C'est ce que proposent les boutons de cette page.": "What to do: the only real gain comes from quitting apps that work for nothing. That's what the buttons on this page offer.",
    "protégée": "protected",
  };
  // Textes avec une valeur variable : [expression, remplacement]
  const PATTERNS = [
    [/^Allumé depuis (.+)$/, "Up for $1"],
    [/^(\d+) min$/, "$1 min"],
    [/^(.+) Go libres$/, "$1 GB free"],
    [/^Batterie (\d+) %(.*)$/, "Battery $1%$2"],
    [/^Autonomie estimée (.+)$/, "Estimated battery life $1"],
    [/^Recharge complète dans (.+)$/, "Fully charged in $1"],
    [/^Rapport enregistré dans Documents : (.+)$/, "Report saved in Documents: $1"],
    [/^Thème « (.*) » appliqué\.$/, "Theme \"$1\" applied."],
    [/^(\d+) fichier\(s\) mis à la Corbeille\.(.*)$/, "$1 file(s) moved to the Trash.$2"],
    [/^Fermée\(s\) : (.+)\.$/, "Closed: $1."],
    [/^Pas ouvert depuis (\d+) jours\.$/, "Not opened for $1 days."],
    [/^Prise il y a (\d+) jours\.$/, "Taken $1 days ago."],
    [/^(\d+) mAh sur (\d+) d'origine$/, "$1 mAh of $2 originally"],
    [/^(\d+) sur (\d+) prévus$/, "$1 of $2 rated"],
    [/^jusqu'à (.+)$/, "up to $1"],
    [/^(\d+) % · fournit l'énergie$/, "$1% · powering the Mac"],
    [/^(\d+) % · en charge$/, "$1% · charging"],
    [/^(\d+) % · charge en pause$/, "$1% · charging paused"],
    [/^Pas ouverte depuis (\d+) jours\. Pour l'enlever proprement : Outils → Désinstaller une appli\.$/, "Not opened for $1 days. To remove it cleanly: Tools → Uninstall an app."],
    [/^Jamais ouverte depuis son installation\. Pour l'enlever proprement : Outils → Désinstaller une appli\.$/, "Never opened since it was installed. To remove it cleanly: Tools → Uninstall an app."],
  ];

  let on = false;
  const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "KBD"]);
  function tr(s) {
    if (!on || typeof s !== "string") return s;
    const k = s.replace(/\s+/g, " ").trim();
    if (!k) return s;
    let v = EN[k];
    if (v == null) for (const [re, rep] of PATTERNS) if (re.test(k)) { v = k.replace(re, rep); break; }
    if (v == null) return s;
    const lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0];
    return lead + v + trail;
  }
  function text(n) {
    const p = n.parentNode; if (!p || SKIP.has(p.nodeName)) return;
    const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v;
  }
  function attrs(el) {
    for (const a of ["title", "placeholder", "aria-label"]) {
      const o = el.getAttribute && el.getAttribute(a);
      if (o) { const v = tr(o); if (v !== o) el.setAttribute(a, v); }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) return text(root);
    if (root.nodeType !== 1 || SKIP.has(root.nodeName)) return;
    attrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? text(n) : attrs(n);
  }
  const obs = new MutationObserver(list => {
    for (const m of list) {
      if (m.type === "characterData") text(m.target);
      else if (m.type === "attributes") attrs(m.target);
      else m.addedNodes.forEach(walk);
    }
  });

  window.AuspexI18n = Object.freeze({
    tr,
    setLang(l) {
      on = l === "en";
      document.documentElement.lang = on ? "en" : "fr";
      if (!on) { obs.disconnect(); return; }
      walk(document.body);
      obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["title", "placeholder", "aria-label"] });
    },
  });
})();
