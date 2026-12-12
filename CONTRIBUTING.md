# Contribuer à Auspex

Merci de ton intérêt ! Auspex reste volontairement simple : Python standard côté serveur, HTML/CSS/JS sans bibliothèque côté interface, Swift pour l'app. Aucune dépendance à installer.

*English speakers: see [the short English section](#in-english) at the end.*

## Règles de base

- **Rien ne sort du Mac.** Pas de télémétrie, pas d'appel vers Internet en dehors des fonctions qui le disent clairement (test de débit, vérification de mise à jour). La politique de sécurité de la page (CSP) bloque de toute façon les connexions vers d'autres sites.
- **Rien n'est supprimé pour de bon.** Tout ce qui « nettoie » passe par la Corbeille de macOS, après confirmation dans l'interface.
- **Pas de `sudo` caché.** Une action qui demande les droits administrateur passe par la fenêtre de mot de passe de macOS, et l'interface le dit avant.
- **Des chiffres vrais.** N'affiche que ce que macOS mesure réellement. Si une valeur est estimée, écris-le.

## Écrire un widget

Le tableau de bord est modulaire : **un widget = un fichier** dans `src/web/widgets/`. Le serveur trouve tout seul les fichiers dont le nom respecte `^[a-z0-9][a-z0-9-]*\.(js|css)$`. Il n'y a rien à déclarer ailleurs.

### Le plus petit widget possible

`src/web/widgets/uptime.js` :

```js
"use strict";
Auspex.widget({
  id: "uptime",                                   // unique, a-z, 0-9, tirets
  name: { fr: "Allumé depuis", en: "Uptime" },
  description: { fr: "Temps écoulé depuis le démarrage.", en: "Time since startup." },
  sizes: ["s", "m"],                              // tailles proposées (voir plus bas)
  size: "s",                                      // taille par défaut
  go: "checkup",                                  // facultatif : page ouverte au clic
  create(el, api) {                               // el : le corps de la carte (vide)
    el.innerHTML = `<div class="wx-big" data-r="v">—</div>`;
    const v = el.querySelector('[data-r="v"]');
    return {
      update(s) {                                 // appelé à chaque mesure (1 à 2 fois par seconde)
        v.textContent = `${Math.floor(s.uptime / 3600)} h`;
      },
      resize(size) {},                            // facultatif : la taille a changé
      destroy() {},                               // facultatif : le widget est retiré
    };
  },
});
```

Si ton widget a besoin de style, ajoute `src/web/widgets/uptime.css` : il est chargé automatiquement. Préfixe tes classes (par exemple `.wt-uptime-…`) pour ne pas toucher au reste.

### Tailles

La grille a 12 colonnes et des rangées de 78 px.

| Taille | Code | Colonnes × rangées |
|---|---|---|
| Petit | `s` | 4 × 2 |
| Moyen | `m` | 6 × 2 |
| Grand | `l` | 6 × 4 |
| Très grand | `xl` | 8 × 4 |
| Pleine largeur | `full` | 12 × 3 |

Sur une fenêtre étroite, la grille passe à 6 puis à 1 colonne. Le corps de chaque carte est un *container* CSS nommé `wb` : adapte ton contenu à la place réelle avec `@container wb (min-height: 200px) { … }` plutôt qu'à la taille choisie.

### L'objet `api`

| Membre | Rôle |
|---|---|
| `api.t({fr, en})` | Texte dans la langue de l'interface |
| `api.ui.dial(host, opts)` | Cadran à arc gradué ; `set(v)` |
| `api.ui.needle(host, opts)` | Manomètre à aiguille (linéaire ou `log: true`) ; `set(v)` |
| `api.ui.ring(host, opts)` | Anneau de pourcentage ; `set(fraction, couleur, sousTexte)` |
| `api.ui.leds(host, opts)` | Vumètre à LED avec crête ; `set(fraction)` |
| `api.ui.bar(host)` | Barre horizontale ; `set(fraction, couleur)` |
| `api.ui.num(el, fmt)` | Nombre qui glisse vers sa nouvelle valeur ; `set(v)` |
| `api.ui.chart(canvas, séries, opts)` | Courbe des 5 dernières minutes. Appelle `.destroy()` dans `destroy()` |
| `api.history(clé)` | Les 300 dernières valeurs : `cpu`, `gpu`, `tcpu`, `tgpu`, `press`, `swapp`, `gw`, `inet`, `nin`, `nout`, `psys`, `pchip`, `pin` |
| `api.fmt` | `nf(v, déc)`, `bytes(o)`, `rate(o/s)`, `W(watts)`, `min(minutes)` |
| `api.esc(texte)` | **Obligatoire** avant d'insérer un texte venu de macOS dans du HTML |
| `api.meta(texte)` | Petit texte à droite du titre |
| `api.colors()` | Couleurs du thème (`cobalt`, `teal`, `amber`, `red`, `gpu`, `ink`…). En CSS, utilise `var(--cobalt)` etc. |
| `api.getJSON(url)` | Lecture d'une route `/api/…` du serveur local (le jeton est ajouté pour toi) |
| `api.openBoost()`, `api.boostInfo()` | Fenêtre « Batterie et fluidité » et ses infos |

Les animations passent par une seule boucle partagée qui s'arrête quand plus rien ne bouge. Elle respecte « Réduire les animations » de macOS et le réglage Animations d'Auspex. N'utilise pas `setInterval` pour animer : utilise `api.ui.*` ou des transitions CSS.

### Ce que contient une mesure (`s`)

Lis une mesure réelle dans le navigateur avec `fetch("/api/now").then(r => r.json())` (Auspex ouvert). Les champs principaux sont : `cpu.usage`, `cpu.tiers[].cores[]`, `gpu`, `temp.cpu`, `temp.gpu`, `mem.pressure_pct`, `disk`, `net.inet.ms`, `power.sys`, `hw.battery`, `fans[]`, `uptime`, `alerts[]`, `th` (seuils d'alerte).

### Avant d'ouvrir une pull request

- Teste ton widget dans toutes ses tailles, en clair et en sombre, avec une fenêtre étroite et une large.
- Teste sur un Mac **sans** la donnée (pas de batterie, pas de ventilateur…) : affiche « — » ou une phrase, jamais une erreur.
- Un widget qui plante n'arrête pas le tableau de bord : la carte affiche « Ce widget n'a pas pu s'afficher ». Regarde la console.
- Lance les vérifications : `python3 tests/run.py` (elles tournent aussi sur GitHub à chaque pull request).

### Sécurité des widgets

Un widget est du code de l'app, pas un module isolé. Il voit la même page et peut appeler les mêmes routes du serveur local. C'est pourquoi :

- seuls les widgets du dépôt sont chargés : il n'y a pas d'installation depuis un site ;
- chaque widget est relu avant d'être accepté ;
- un widget **lit** des mesures. Il n'appelle jamais une route qui modifie le Mac (Corbeille, fermeture d'apps, purge…), sauf en ouvrant une fenêtre existante qui demande confirmation, comme `api.openBoost()`.

## Le reste du code

- `src/server.py` : serveur local (127.0.0.1 seulement, jeton obligatoire, vérification de l'hôte et de l'origine).
- `src/actions.py` : actions sur le Mac (toujours via la Corbeille ou une fenêtre de macOS).
- `src/web/` : interface (`app.js`, `dash.js` pour le tableau de bord, `widgets/`).
- `app/main.swift` : app native (fenêtre, Touch ID, menu, réglages de l'app).

## In English

Auspex has no dependencies: Python standard library, plain HTML/CSS/JS, and Swift for the app shell. To add a dashboard widget, drop one file in `src/web/widgets/` that calls `Auspex.widget({ id, name, description, sizes, size, create(el, api) })`. `create` returns `{ update(snapshot), resize(size), destroy() }`. An optional `.css` file with the same name is loaded automatically. Use the `api.ui` gauges for animation, always pass macOS-provided text through `api.esc`, and never call routes that change the Mac. Run `python3 tests/run.py` before opening a pull request.
