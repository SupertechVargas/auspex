"""
Auspex — actions : analyse du stockage, Corbeille, applications ouvertes.

Règles de sécurité appliquées ici (pas seulement dans l'interface) :
  - On ne supprime jamais directement : tout part dans la Corbeille de macOS
    (NSFileManager.trashItemAtURL), donc « Remettre » reste possible depuis le Finder.
  - Le seul geste définitif est « Vider la Corbeille », fait par le Finder.
  - Le navigateur n'envoie jamais un chemin : il envoie l'identifiant d'un élément
    trouvé par la dernière analyse. Le chemin est revérifié avant l'action
    (sous le dossier personnel, pas un dossier racine protégé, pas de lien symbolique).
  - « Quitter une appli » ne vise qu'une appli avec fenêtre listée par macOS,
    jamais le Finder ni Auspex ; l'appli peut demander d'enregistrer avant de fermer.
  - Rien ici ne demande sudo.
"""
from __future__ import annotations

import ctypes
import os
import re
import stat
import subprocess
import threading
import time
from pathlib import Path

HOME = Path.home()

# Dossiers qu'on ne met jamais à la Corbeille en entier.
PROTECTED = {HOME, HOME / "Library", HOME / "Library/Caches", HOME / "Library/Logs",
             HOME / "Library/Application Support", HOME / "Documents", HOME / "Desktop",
             HOME / "Downloads", HOME / "Movies", HOME / "Music", HOME / "Pictures",
             HOME / ".cache", HOME / "Applications"}

# Caches de développement connus : sûrs à effacer, ils se reconstruisent (re-téléchargement).
DEV_CACHES = [
    (".cache/uv", "Cache uv (Python)", "Re-téléchargé au prochain « uv sync »."),
    (".cache/pip", "Cache pip", "Re-téléchargé à la prochaine installation."),
    ("Library/Caches/pip", "Cache pip", "Re-téléchargé à la prochaine installation."),
    (".cache/huggingface", "Modèles Hugging Face", "Les modèles d'IA seront re-téléchargés s'ils servent encore."),
    (".npm/_cacache", "Cache npm", "Re-téléchargé à la prochaine installation."),
    ("Library/Caches/Yarn", "Cache Yarn", "Re-téléchargé à la prochaine installation."),
    ("Library/Developer/Xcode/DerivedData", "Xcode DerivedData", "Recompilé au prochain build."),
    ("Library/Developer/CoreSimulator/Caches", "Caches du simulateur iOS", "Reconstruits automatiquement."),
    (".gradle/caches", "Cache Gradle", "Re-téléchargé au prochain build."),
    (".cargo/registry/cache", "Cache Cargo (Rust)", "Re-téléchargé au prochain build."),
    ("Library/Developer/Xcode/iOS DeviceSupport", "Symboles d'iPhone (Xcode)", "Recopiés au prochain branchement de l'iPhone."),
    ("Library/iTunes/iPhone Software Updates", "Mises à jour d'iPhone (.ipsw)", "Retéléchargées par le Finder si besoin."),
]
INSTALLER_EXT = {".dmg", ".pkg", ".iso", ".xip", ".mpkg"}
BIG_FILE_MIN = 100 * 1024**2
BIG_SKIP = {HOME / "Library", HOME / "Applications"}     # mesurés à part
# Caches des applis Electron et Chromium, rangés hors de Library/Caches : recréés au lancement.
APP_CACHE_DIRS = ("Cache", "Cache.noindex", "Code Cache", "GPUCache", "CachedData")
WALLPAPERS = HOME / "Library/Application Support/com.apple.wallpaper/aerials/videos"
SKIP_BUNDLES = (".app", ".photoslibrary", ".musiclibrary", ".tvlibrary", ".fcpbundle", ".imovielibrary")
OLD_DOWNLOAD_DAYS = 90
UNUSED_APP_DAYS = 60
OLD_SCREENSHOT_DAYS = 30
SCREENSHOT_PREFIXES = ("Capture d’écran", "Capture d'écran", "Enregistrement de l’écran", "Enregistrement de l'écran",
                       "Screenshot", "Screen Recording")
# Carte « où va la place » : dossiers mesurés. Les dossiers que macOS protège (Containers, Mail, Messages…)
# ne sont pas parcourus : les lire ferait apparaître des demandes d'autorisation.
MAP_HOME = [("Desktop", "Bureau"), ("Documents", "Documents"), ("Downloads", "Téléchargements"),
            ("Movies", "Films"), ("Music", "Musique"), ("Pictures", "Images"), ("Applications", "Applications (perso)")]
MAP_LIBRARY = [("Library/Application Support", "Données des applis"), ("Library/Caches", "Caches"),
               ("Library/Logs", "Journaux"), ("Library/Developer", "Outils de développement")]


# Rangés par macOS sur le volume de données : mesurés pour information, jamais proposés.
SYSTEM_DIRS = [("/System/Volumes/Data/System/Library/AssetsV2", "Siri, dictée et modèles d'Apple"),
               ("/private/var", "Fichiers de travail de macOS"), ("/Library", "Bibliothèque commune")]
# Lus seulement si tu as donné l'« Accès complet au disque » à Auspex.
PRIVATE_DIRS = [(".Trash", "Corbeille"), ("Pictures/Photos Library.photoslibrary", "Photothèque"),
                ("Library/Messages", "Messages"), ("Library/Mail", "Mail"), ("Library/Containers", "Applis en bac à sable"),
                ("Library/Group Containers", "Données partagées des applis")]
KEEP_LOGS = {"DiagnosticReports", "Auspex", "CrashReporter"}        # utiles au Diagnostic : jamais touchés


# --------------------------------------------------------------------------
# Tailles
# --------------------------------------------------------------------------
def tree_size(path: Path, deadline: float | None = None) -> int:
    """Taille réellement occupée sur le disque (blocs), sans suivre les liens."""
    try:
        st = os.lstat(path)
    except OSError:
        return 0
    if not stat.S_ISDIR(st.st_mode):
        return st.st_blocks * 512
    total = 0
    stack = [str(path)]
    while stack:
        if deadline and time.time() > deadline:
            break
        d = stack.pop()
        try:
            with os.scandir(d) as it:
                for e in it:
                    try:
                        s = e.stat(follow_symlinks=False)
                    except OSError:
                        continue
                    if stat.S_ISDIR(s.st_mode):
                        stack.append(e.path)
                    else:
                        total += s.st_blocks * 512
        except OSError:
            continue
    return total


def unused_apps(now: float, deadline: float) -> list[tuple[Path, int, int | None]]:
    """Applis (dans /Applications et ~/Applications) pas ouvertes depuis UNUSED_APP_DAYS jours.
    Renvoie (chemin, taille, jours depuis la dernière ouverture ou None si jamais ouverte)."""
    from datetime import datetime
    apps = []
    for root in (Path("/Applications"), HOME / "Applications"):
        try:
            apps += [p for p in root.iterdir() if p.suffix == ".app" and not p.is_symlink()]
        except OSError:
            pass
    if not apps:
        return []
    try:
        raw = subprocess.run(["/usr/bin/mdls", "-name", "kMDItemLastUsedDate", "-raw", *map(str, apps)],
                             capture_output=True, timeout=20).stdout.decode(errors="replace")
    except Exception:  # noqa: BLE001
        return []
    dates = raw.split("\0")
    out = []
    for app, d in zip(apps, dates):
        if time.time() > deadline:
            break
        d = d.strip()
        if d and d != "(null)":
            try:
                last = datetime.strptime(d, "%Y-%m-%d %H:%M:%S %z").timestamp()
            except ValueError:
                continue
        else:
            try:
                last = None if now - os.lstat(app).st_birthtime > UNUSED_APP_DAYS * 86400 else now
            except (OSError, AttributeError):
                continue
        if last is not None and now - last < UNUSED_APP_DAYS * 86400:
            continue
        size = tree_size(app, now + 60)
        if size >= 50 * 1024**2:
            out.append((app, size, None if last is None else int((now - last) / 86400)))
    return out


# --------------------------------------------------------------------------
# Analyse du stockage
# --------------------------------------------------------------------------
class Scanner:
    def __init__(self):
        self.lock = threading.Lock()
        self.running = False
        self.step = ""
        self.progress = 0.0
        self.result: dict | None = None
        self.items: dict[str, dict] = {}   # id -> {path, trashable}
        self._n = 0

    def status(self) -> dict:
        with self.lock:
            return {"running": self.running, "step": self.step, "progress": round(self.progress, 2),
                    "result": self.result}

    def start(self) -> bool:
        with self.lock:
            if self.running:
                return False
            self.running, self.progress, self.step = True, 0.0, "Démarrage"
        threading.Thread(target=self._run, daemon=True).start()
        return True

    def _set(self, step: str, progress: float):
        with self.lock:
            self.step, self.progress = step, progress

    def _item(self, items: dict, path: Path, name: str, size: int, trashable: bool, note: str = "") -> dict:
        self._n += 1
        iid = f"i{self._n}"
        items[iid] = {"path": str(path), "trashable": trashable}
        try:
            mtime = os.lstat(path).st_mtime
        except OSError:
            mtime = None
        return {"id": iid, "name": name, "path": str(path).replace(str(HOME), "~", 1),
                "size": size, "mtime": mtime, "trashable": trashable, "note": note}

    def _children(self, items, root: Path, deadline: float, min_size=1024 * 1024) -> list:
        out = []
        try:
            entries = sorted(root.iterdir())
        except OSError:
            return out
        for p in entries:
            if p.is_symlink():
                continue
            size = tree_size(p, deadline)
            if size >= min_size:
                out.append(self._item(items, p, p.name, size, True))
        out.sort(key=lambda x: -x["size"])
        return out

    def _run(self):
        items: dict[str, dict] = {}
        cats = []
        try:
            gui = list_gui_apps()
            running = {str(v).lower() for a in gui for v in (a.get("id"), a.get("name")) if v}
            # 1. Caches des applications
            self._set("Caches des applications", 0.05)
            caches = [c for c in self._children(items, HOME / "Library/Caches", time.time() + 20)
                      if not c["name"].startswith("com.apple.") and "auspex" not in c["name"].lower()]
            try:
                support = [p for p in (HOME / "Library/Application Support").iterdir() if not p.is_symlink()]
            except OSError:
                support = []
            for p in support:
                for d in APP_CACHE_DIRS:
                    size = tree_size(p / d, time.time() + 5) if (p / d).is_dir() else 0
                    if size >= 1024 * 1024:
                        caches.append(self._item(items, p / d, f"{p.name} · {d}", size, True))
            for c in caches:
                owner = c["name"].split(" · ")[0].lower()
                if any(owner == r or owner.startswith(r + ".") for r in running):
                    c["note"], c["trashable"] = "Appli ouverte : quitte-la, puis relance l'analyse.", False
                    items[c["id"]]["trashable"] = False
            # Vidéos de fond d'écran téléchargées par macOS
            walls = self._children(items, WALLPAPERS, time.time() + 5)
            for w in walls:
                w["name"] = "Vidéo de fond d'écran"
                w["note"] = "macOS la retélécharge si ce fond animé est encore choisi."
            cats.append({"key": "wallpapers", "title": "Fonds d'écran animés", "icon": "image", "desc": "", "items": walls})
            cats.append({"key": "caches", "title": "Caches des applications", "icon": "layers",
                         "desc": "Fichiers temporaires que les applis recréent au besoin. Sans risque, "
                                 "mais la place se reprend petit à petit.",
                         "items": caches})
            # 2. Journaux
            self._set("Journaux", 0.25)
            logs = [i for i in self._children(items, HOME / "Library/Logs", time.time() + 10)
                    if i["name"] not in KEEP_LOGS]
            cats.append({"key": "logs", "title": "Journaux (logs)", "icon": "doc",
                         "desc": "Historiques d'erreurs et d'activité des applis. Sans risque.",
                         "items": logs})
            # 3. Installateurs
            self._set("Installateurs téléchargés", 0.35)
            inst = []
            dl = HOME / "Downloads"
            try:
                for p in sorted(dl.iterdir()):
                    if p.suffix.lower() in INSTALLER_EXT and not p.is_symlink():
                        inst.append(self._item(items, p, p.name, tree_size(p), True))
            except OSError:
                pass
            inst.sort(key=lambda x: -x["size"])
            cats.append({"key": "installers", "title": "Installateurs (.dmg, .pkg)", "icon": "box",
                         "desc": "Fichiers d'installation déjà utilisés dans Téléchargements. "
                                 "Les applis installées restent en place.",
                         "items": inst})
            # 4. Caches de développement
            self._set("Caches de développement", 0.45)
            dev = []
            for rel, title, note in DEV_CACHES:
                p = HOME / rel
                if p.exists() and not p.is_symlink():
                    size = tree_size(p, time.time() + 20)
                    if size > 0:
                        dev.append(self._item(items, p, title, size, True, note))
            dev.sort(key=lambda x: -x["size"])
            cats.append({"key": "dev", "title": "Caches de développement", "icon": "code",
                         "desc": "Paquets Python, npm, modèles d'IA… téléchargés une fois et gardés en réserve.",
                         "items": dev})
            # 5. Gros fichiers
            self._set("Gros fichiers (> 100 Mo)", 0.6)
            big = []
            deadline = time.time() + 25
            for dirpath, dirnames, filenames in os.walk(HOME, onerror=lambda e: None):
                if time.time() > deadline:
                    break
                dirnames[:] = [d for d in dirnames if not d.startswith(".") and not d.endswith(SKIP_BUNDLES)
                               and Path(dirpath) / d not in BIG_SKIP]
                for f in filenames:
                    p = Path(dirpath) / f
                    try:
                        st = os.lstat(p)
                    except OSError:
                        continue
                    if stat.S_ISREG(st.st_mode) and st.st_blocks * 512 >= BIG_FILE_MIN:
                        if p.suffix.lower() in INSTALLER_EXT and p.parent == dl:
                            continue  # déjà dans « Installateurs »
                        big.append(self._item(items, p, f, st.st_blocks * 512, True,
                                              "Fichier personnel : vérifie avant de le jeter."))
            big.sort(key=lambda x: -x["size"])
            cats.append({"key": "big", "title": "Gros fichiers personnels", "icon": "file",
                         "desc": "Fichiers de plus de 100 Mo dans ton dossier personnel. À trier toi-même.",
                         "items": big[:30]})
            # 5 bis. Vieux téléchargements et anciennes captures d'écran
            self._set("Vieux téléchargements", 0.7)
            now = time.time()
            old = []
            try:
                for p in sorted(dl.iterdir()):
                    if p.name.startswith(".") or p.is_symlink() or p.suffix.lower() in INSTALLER_EXT:
                        continue
                    try:
                        st = os.lstat(p)
                    except OSError:
                        continue
                    last_use = max(st.st_mtime, st.st_atime)
                    if now - last_use > OLD_DOWNLOAD_DAYS * 86400:
                        size = tree_size(p, now + 5)
                        if size >= 1024 * 1024:
                            old.append(self._item(items, p, p.name, size, True,
                                                  f"Pas ouvert depuis {int((now - last_use) / 86400)} jours."))
            except OSError:
                pass
            old.sort(key=lambda x: -x["size"])
            cats.append({"key": "olddl", "title": f"Téléchargements oubliés (plus de {OLD_DOWNLOAD_DAYS} jours)", "icon": "clock",
                         "desc": "Fichiers de Téléchargements que tu n'as ni ouverts ni modifiés depuis 3 mois. À vérifier avant de jeter.",
                         "items": old[:40]})
            shots = []
            for root in (HOME / "Desktop", HOME / "Pictures/Screenshots"):
                try:
                    entries = list(root.iterdir())
                except OSError:
                    continue
                for p in entries:
                    if not p.name.startswith(SCREENSHOT_PREFIXES) or p.is_symlink():
                        continue
                    try:
                        st = os.lstat(p)
                    except OSError:
                        continue
                    if stat.S_ISREG(st.st_mode) and now - st.st_mtime > OLD_SCREENSHOT_DAYS * 86400:
                        shots.append(self._item(items, p, p.name, st.st_blocks * 512, True,
                                                f"Prise il y a {int((now - st.st_mtime) / 86400)} jours."))
            shots.sort(key=lambda x: -x["size"])
            cats.append({"key": "shots", "title": f"Anciennes captures d'écran (plus de {OLD_SCREENSHOT_DAYS} jours)", "icon": "image",
                         "desc": "Captures et enregistrements d'écran restés sur le Bureau.",
                         "items": shots[:60]})
            # 5 ter. Applis peu utilisées (lecture seule : on passe par le désinstalleur)
            self._set("Applis peu utilisées", 0.75)
            unused = []
            for app, size, days in unused_apps(now, time.time() + 30):
                note = (f"Pas ouverte depuis {days} jours." if days is not None else "Jamais ouverte depuis son installation.") \
                    + " Pour l'enlever proprement : Outils → Désinstaller une appli."
                unused.append(self._item(items, app, app.stem, size, False, note))
            unused.sort(key=lambda x: -x["size"])
            cats.append({"key": "unusedapps", "title": f"Applis peu utilisées (plus de {UNUSED_APP_DAYS} jours)", "icon": "box",
                         "desc": "Applis installées que tu n'ouvres plus. Le désinstalleur d'Auspex les enlève avec leurs fichiers cachés.",
                         "items": unused[:30]})
            # 6. Gros dossiers d'applis (lecture seule)
            self._set("Données des applications", 0.8)
            asup = []
            # Containers / Group Containers sont exclus : les lire déclenche une demande d'autorisation macOS.
            for root in (HOME / "Library/Application Support",):
                try:
                    entries = list(root.iterdir())
                except OSError:
                    continue
                for p in entries:
                    if p.is_symlink() or p in WALLPAPERS.parents:
                        continue
                    size = tree_size(p, time.time() + 6)
                    if size >= 200 * 1024**2:
                        asup.append(self._item(items, p, p.name, size, False,
                                               "À nettoyer depuis l'appli elle-même (ou la désinstaller)."))
            asup.sort(key=lambda x: -x["size"])
            cats.append({"key": "appdata", "title": "Données des applications", "icon": "folder",
                         "desc": "Ce que les applis stockent (jeux, IA, messageries). Affiché pour information : "
                                 "Auspex ne les supprime pas, car l'appli pourrait ne plus marcher.",
                         "items": asup[:15]})
            self._set("Doublons", 0.85)
            import dupes
            finder = dupes.DupeFinder()
            finder._run()
            cats.append({"key": "dupes", "title": "Doublons", "icon": "file", "desc": "",
                         "items": self._merge_dupes(items, cats, finder.status()["groups"])})
            for c in cats:
                for i in c["items"]:
                    recent = c["key"] == "installers" and now - (i["mtime"] or now) < 7 * 86400
                    if recent:
                        i["note"] = "Téléchargé il y a moins de 7 jours : garde-le si tu ne l'as pas encore installé."
                    i["safe"] = i["trashable"] and not recent and (c["key"] in ("caches", "logs", "installers")
                                                    or c["key"] == "dev" and "huggingface" not in i["path"])
                c["total"] = sum(i["size"] for i in c["items"] if i["trashable"])
                c["total_all"] = sum(i["size"] for i in c["items"])
            # 7. Carte : où va la place (lecture seule)
            self._set("Carte du disque", 0.9)
            fmap = []
            for rel, label in MAP_HOME + MAP_LIBRARY:
                pth = HOME / rel
                if pth.exists() and not pth.is_symlink():
                    fmap.append({"label": label, "path": "~/" + rel, "size": tree_size(pth, time.time() + 15)})
            fmap.append({"label": "Applications (toutes)", "path": "/Applications",
                         "size": tree_size(Path("/Applications"), time.time() + 15)})
            for path, label in SYSTEM_DIRS:
                fmap.append({"label": label, "path": path, "size": tree_size(Path(path), time.time() + 15)})
            full = full_disk_access()
            if full:
                for rel, label in PRIVATE_DIRS:
                    size = tree_size(HOME / rel, time.time() + 15)
                    if size:
                        fmap.append({"label": label, "path": "~/" + rel, "size": size})
            fmap.sort(key=lambda x: -x["size"])
            result = {"ts": time.time(), "categories": cats, "map": fmap, "full_access": full}
            with self.lock:
                self.items, self.result = items, result
            self._set("Terminé", 1.0)
        except Exception as e:  # noqa: BLE001
            self._set(f"Erreur : {e}", 1.0)
        finally:
            with self.lock:
                self.running = False

    def _merge_dupes(self, items: dict, cats: list, groups: list) -> list:
        """Ajoute les copies en trop à la liste unique. La copie gardée n'y figure jamais, ni seule ni dans un
        dossier proposé : même en cochant tout, il reste un exemplaire de chaque fichier."""
        out = []
        for g in groups:
            files = [f["path"] for f in g["files"]]
            listed = {i["path"] for c in cats for i in c["items"] if i["trashable"]}
            if any(f.startswith(p + "/") for f in files for p in listed):
                continue
            for c in cats:
                for i in [i for i in c["items"] if i["path"] in files]:
                    items.pop(i["id"], None)
                    c["items"].remove(i)
            keep = next(f["path"] for f in g["files"] if f["keep"])
            for f in g["files"]:
                if not f["keep"]:
                    p = Path(f["path"].replace("~", str(HOME), 1))
                    out.append(self._item(items, p, f["name"], g["size"], True, f"Copie identique gardée : {keep}"))
        return out

    # ------------------------------------------------------------------
    def resolve(self, iid: str, need_trashable: bool) -> Path | None:
        with self.lock:
            it = self.items.get(iid)
        if not it or (need_trashable and not it["trashable"]):
            return None
        p = Path(it["path"])
        return p if safe_target(p) else None

    def forget(self, ids):
        with self.lock:
            for i in ids:
                self.items.pop(i, None)
            if self.result:
                for c in self.result["categories"]:
                    c["items"] = [x for x in c["items"] if x["id"] not in ids]
                    c["total"] = sum(i["size"] for i in c["items"] if i["trashable"])
                    c["total_all"] = sum(i["size"] for i in c["items"])


def full_disk_access() -> bool:
    """Auspex a-t-il l'« Accès complet au disque » ? La Corbeille est illisible sans lui. Ne déclenche aucune demande."""
    try:
        os.listdir(HOME / ".Trash")
        return True
    except PermissionError:
        return False
    except OSError:
        return True


def safe_target(p: Path) -> bool:
    """Le chemin doit exister, être sous le dossier personnel, sans lien, hors dossiers racines."""
    try:
        if p.is_symlink() or not p.exists():
            return False
        real = p.resolve()
    except OSError:
        return False
    if real != p.absolute():
        return False
    if real in PROTECTED or HOME not in real.parents:
        return False
    if (HOME / ".Trash") in real.parents:
        return False
    return True


# --------------------------------------------------------------------------
# Passerelles macOS (JavaScript for Automation, sans droit spécial)
# --------------------------------------------------------------------------
JXA_TRASH = r"""
ObjC.import('Foundation');
function run(argv){ var out=[]; for (var i=0;i<argv.length;i++){ var url=$.NSURL.fileURLWithPath(argv[i]);
 var ok=$.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError(url,null,$());
 out.push(!!ok);} return JSON.stringify(out);}
"""

JXA_APPS = r"""
ObjC.import('AppKit');
function run(){ var a=$.NSWorkspace.sharedWorkspace.runningApplications; var out=[];
 for (var i=0;i<a.count;i++){ var x=a.objectAtIndex(i); if (x.activationPolicy!=0) continue;
  out.push({pid:x.processIdentifier, name:ObjC.unwrap(x.localizedName),
   bundle: x.bundleURL.isNil()?null:ObjC.unwrap(x.bundleURL.path), id: ObjC.unwrap(x.bundleIdentifier),
   active: !!x.active, hidden: !!x.hidden}); }
 return JSON.stringify(out);}
"""

JXA_QUIT = r"""
ObjC.import('AppKit');
function run(argv){ var app=$.NSRunningApplication.runningApplicationWithProcessIdentifier(parseInt(argv[0]));
 if (app.isNil()) return 'absent';
 var ok = argv[1]==='force' ? app.forceTerminate : app.terminate; return ok ? 'ok' : 'refus'; }
"""


def _jxa(script: str, *args: str, timeout=20) -> str:
    out = subprocess.run(["/usr/bin/osascript", "-l", "JavaScript", "-e", script, *args],
                         capture_output=True, text=True, timeout=timeout)
    return out.stdout.strip()


def trash_paths(paths: list[Path]) -> list[bool]:
    if not paths:
        return []
    try:
        _jxa(JXA_TRASH, *[str(p) for p in paths], timeout=120)
    except Exception:  # noqa: BLE001
        pass
    # Vérité terrain : l'élément a-t-il bien quitté sa place ?
    return [not os.path.lexists(p) for p in paths]


def empty_trash() -> tuple[bool, str]:
    # La 1re fois, macOS demande « Auspex veut contrôler le Finder » : osascript peut rendre la main avant
    # ta réponse. On attend donc ta réponse (jusqu'à 2 min) en réessayant toutes les 3 s.
    deadline = time.time() + 120
    while True:
        try:
            out = subprocess.run(["/usr/bin/osascript", "-e", 'tell application "Finder" to empty trash'],
                                 capture_output=True, text=True, timeout=300)
        except subprocess.TimeoutExpired:
            return False, "Le Finder met trop de temps à vider la Corbeille."
        err = out.stderr
        waiting = out.returncode != 0 and ("-1743" in err or "-1712" in err or "-600" in err)
        if not waiting or time.time() > deadline:
            break
        time.sleep(3)
    if out.returncode != 0:
        err = out.stderr.strip()
        if "-1743" in err or "autoris" in err.lower() or "not allowed" in err.lower():
            return False, ("macOS n'a pas encore autorisé Auspex à piloter le Finder : "
                           "Réglages Système → Confidentialité et sécurité → Automatisation.")
        return False, err[-200:] or "Échec"
    return True, "Corbeille vidée."


def reveal(p: Path):
    subprocess.run(["/usr/bin/open", "-R", str(p)], timeout=10)


# --------------------------------------------------------------------------
# Applications ouvertes + mémoire
# --------------------------------------------------------------------------
_apps_cache: dict = {"ts": 0.0, "data": []}
NEVER_QUIT = {"io.github.supertechvargas.auspex", "com.apple.finder", "com.apple.loginwindow", "com.apple.dock", "com.apple.systemuiserver"}


def list_gui_apps() -> list[dict]:
    import json
    if time.time() - _apps_cache["ts"] < 2:
        return _apps_cache["data"]
    try:
        data = json.loads(_jxa(JXA_APPS, timeout=10) or "[]")
    except Exception:  # noqa: BLE001
        data = []
    _apps_cache.update(ts=time.time(), data=data)
    return data


_proc = ctypes.CDLL("/usr/lib/libproc.dylib") if os.path.exists("/usr/lib/system") else None


def footprint(pid: int) -> int | None:
    """Mémoire réelle d'un processus, compressée comprise : le chiffre du Moniteur d'activité (ri_phys_footprint).
    None si macOS refuse (processus du système ou d'un autre compte)."""
    buf = (ctypes.c_uint64 * 64)()
    if _proc is None or _proc.proc_pid_rusage(pid, 0, ctypes.byref(buf)) != 0:
        return None
    return buf[9]      # uuid (2 mots), puis 7 compteurs, puis ri_phys_footprint


def ps_table() -> list[dict]:
    """« rss » : mémoire réelle ; à défaut (« exact » faux) celle de ps, qui oublie la mémoire compressée."""
    out = subprocess.run(["/bin/ps", "-axo", "pid=,ppid=,uid=,rss=,%cpu=,comm="],
                         capture_output=True, text=True, timeout=10).stdout
    rows = []
    for line in out.splitlines():
        parts = line.split(None, 5)
        if len(parts) < 6:
            continue
        try:
            real = footprint(int(parts[0]))
            rows.append({"pid": int(parts[0]), "ppid": int(parts[1]), "uid": int(parts[2]),
                         "rss": real or int(parts[3]) * 1024, "exact": bool(real), "cpu": float(parts[4].replace(",", ".")),
                         "cmd": parts[5]})
        except ValueError:
            continue
    return rows


def apps_and_procs() -> dict:
    rows = ps_table()
    wk = webkit_owners()
    apps = []
    me = os.getpid()
    uid = os.getuid()
    for a in list_gui_apps():
        b = a.get("bundle")
        if not b:
            continue
        prefix = b.rstrip("/") + "/"
        procs = [r for r in rows if r["cmd"].startswith(prefix)]
        nm = a.get("name") or Path(b).stem
        web = [r for r in rows if wk.get(r["pid"]) == nm and not r["cmd"].startswith(prefix)]
        procs += web
        apps.append({"web_rss": sum(r["rss"] for r in web), "web_n": len(web),
            "pid": a["pid"], "name": a.get("name") or Path(b).stem, "id": a.get("id"),
            "rss": sum(r["rss"] for r in procs), "cpu": round(sum(r["cpu"] for r in procs), 1),
            "nproc": len(procs),
            "quittable": a.get("id") not in NEVER_QUIT and a["pid"] != me,
            "active": bool(a.get("active")), "hidden": bool(a.get("hidden")),
        })
    apps.sort(key=lambda x: -x["rss"])
    top = sorted(rows, key=lambda r: -r["rss"])[:12]
    procs = [{"pid": r["pid"], "name": Path(r["cmd"]).name, "rss": r["rss"], "cpu": r["cpu"],
              "mine": r["uid"] == uid, "exact": r["exact"]} for r in top]
    top_cpu = sorted(rows, key=lambda r: -r["cpu"])[:8]
    cpu = [{"pid": r["pid"], "name": Path(r["cmd"]).name, "cpu": r["cpu"], "rss": r["rss"]} for r in top_cpu]
    return {"apps": apps, "procs": procs, "cpu": cpu, "ts": time.time()}


def quit_app(pid: int, force: bool) -> tuple[bool, str]:
    _apps_cache["ts"] = 0
    apps = {a["pid"]: a for a in list_gui_apps()}
    a = apps.get(pid)
    if not a:
        return False, "Cette appli n'est plus ouverte."
    if a.get("id") in NEVER_QUIT or pid == os.getpid():
        return False, "Cette appli est protégée."
    res = _jxa(JXA_QUIT, str(pid), "force" if force else "normal", timeout=10)
    _apps_cache["ts"] = 0
    if res == "ok":
        return True, (f"{a.get('name')} : fermeture forcée." if force else
                      f"{a.get('name')} : demande de fermeture envoyée (l'appli peut demander d'enregistrer).")
    return False, f"{a.get('name')} : macOS a refusé ({res})."


# ------------------------------------------------------------------ purge (cache disque)
# « purge » vide le cache de fichiers de macOS. Elle ne touche pas à la mémoire des applis.
# Elle exige les droits administrateur : macOS affiche sa propre fenêtre de mot de passe,
# Auspex ne voit jamais le mot de passe et ne garde aucun droit ensuite.
_purge_lock = threading.Lock()


def vm_snapshot() -> dict:
    out = subprocess.run(["/usr/bin/vm_stat"], capture_output=True, text=True, timeout=5).stdout
    page = 16384
    vals = {}
    for line in out.splitlines():
        if "page size of" in line:
            try:
                page = int(line.split("page size of")[1].split()[0])
            except (IndexError, ValueError):
                pass
        elif ":" in line:
            k, _, v = line.rpartition(":")
            v = v.strip().rstrip(".")
            if v.isdigit():
                vals[k.strip().strip('"')] = int(v) * page
    return {"free": vals.get("Pages free", 0) + vals.get("Pages speculative", 0),
            "cache": vals.get("File-backed pages", 0),
            "inactive": vals.get("Pages inactive", 0)}


def purge() -> dict:
    if not _purge_lock.acquire(blocking=False):
        return {"ok": False, "msg": "Une purge est déjà en cours."}
    try:
        before = vm_snapshot()
        try:
            out = subprocess.run(
                ["/usr/bin/osascript", "-e",
                 'do shell script "/usr/sbin/purge" with prompt "Auspex veut vider le cache disque (purge)." '
                 'with administrator privileges'],
                capture_output=True, text=True, timeout=180)
        except subprocess.TimeoutExpired:
            return {"ok": False, "msg": "Pas de réponse à la demande de mot de passe."}
        if out.returncode != 0:
            err = out.stderr.strip()
            if "-128" in err:
                return {"ok": False, "msg": "Annulé : rien n'a été fait."}
            return {"ok": False, "msg": "macOS a refusé : " + err[-160:]}
        time.sleep(1.0)
        after = vm_snapshot()
        return {"ok": True, "before": before, "after": after,
                "freed": after["free"] - before["free"]}
    finally:
        _purge_lock.release()


# ------------------------------------------------------------------ outils de maintenance
# Chaque outil est une commande FIXE (aucune donnée du navigateur n'entre dans une commande).
# Ceux qui exigent les droits administrateur passent par la fenêtre de mot de passe de macOS.
import plistlib  # noqa: E402
import socket  # noqa: E402

_tool_lock = threading.Lock()


def _admin(shell: str, prompt: str, timeout=300) -> tuple[bool, str]:
    script = f'do shell script "{shell}" with prompt "{prompt}" with administrator privileges'
    try:
        out = subprocess.run(["/usr/bin/osascript", "-e", script], capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return False, "Pas de réponse à la demande de mot de passe."
    if out.returncode != 0:
        err = out.stderr.strip()
        return False, "Annulé : rien n'a été fait." if "-128" in err else "macOS a refusé : " + err[-160:]
    return True, out.stdout.strip()


def _dns_ms(host="apple.com") -> float | None:
    t = time.perf_counter()
    try:
        socket.getaddrinfo(host, 443)
    except OSError:
        return None
    return round((time.perf_counter() - t) * 1000, 1)


def _pid_of(name: str) -> int | None:
    out = subprocess.run(["/usr/bin/pgrep", "-x", name], capture_output=True, text=True).stdout.split()
    return int(out[0]) if out else None


def _restart(name: str) -> dict:
    before = _pid_of(name)
    subprocess.run(["/usr/bin/killall", name], capture_output=True, timeout=10)
    after = None
    for _ in range(20):          # macOS relance Finder et Dock tout seul
        time.sleep(0.25)
        after = _pid_of(name)
        if after and after != before:
            break
    ok = bool(after and after != before)
    return {"ok": ok, "msg": f"{name} relancé (processus {before} → {after})." if ok else f"{name} ne s'est pas relancé : ouvre-le depuis le Dock."}


def _verify_disk() -> dict:
    try:
        info = subprocess.run(["/usr/sbin/diskutil", "info", "-plist", "/"], capture_output=True, timeout=10).stdout
        cont = plistlib.loads(info).get("APFSContainerReference") or "disk3"
        t = time.time()
        out = subprocess.run(["/usr/sbin/diskutil", "verifyVolume", cont], capture_output=True, text=True, timeout=600)
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "msg": f"Vérification impossible : {e}"}
    txt = out.stdout + out.stderr
    warns = sorted({l.split("warning:", 1)[1].strip() for l in txt.splitlines() if "warning:" in l
                    and "deferred repairs" not in l and "entire APFS container" not in l})
    good = "appears to be OK" in txt and out.returncode == 0
    msg = (f"SSD vérifié en {time.time() - t:.0f} s : système de fichiers sain."
           if good else "Le contrôle signale un problème : lance S.O.S. dans Utilitaire de disque.")
    if good and warns:
        msg += f" {len(warns)} remarque(s) technique(s) sans gravité : le verdict d'APFS reste « OK »."
    return {"ok": good, "msg": msg, "details": warns[:6]}


def run_tool(tid: str) -> dict:
    if not _tool_lock.acquire(blocking=False):
        return {"ok": False, "msg": "Un autre outil est déjà en cours."}
    try:
        if tid == "purge":
            return purge()
        if tid == "dns":
            before = _dns_ms()
            ok, msg = _admin("/usr/bin/dscacheutil -flushcache; /usr/bin/killall -HUP mDNSResponder",
                             "Auspex veut vider le cache DNS.", timeout=180)
            if not ok:
                return {"ok": False, "msg": msg}
            after = _dns_ms()
            return {"ok": True, "msg": "Cache DNS vidé. Résolution d'apple.com : "
                    + (f"{after} ms (avant : {before} ms, c'était en cache)." if after is not None else "échec, vérifie le réseau.")}
        if tid == "firewall":
            ok, msg = _admin("/usr/libexec/ApplicationFirewall/socketfilterfw --setglobalstate on",
                             "Auspex veut activer le coupe-feu de macOS.", timeout=180)
            return {"ok": ok, "msg": "Coupe-feu activé." if ok else msg}
        if tid == "finder":
            return _restart("Finder")
        if tid == "dock":
            return _restart("Dock")
        if tid == "verify":
            return _verify_disk()
        if tid == "spotlight":
            ok, msg = _admin("/usr/bin/mdutil -E /", "Auspex veut reconstruire l'index Spotlight.", timeout=180)
            if not ok:
                return {"ok": False, "msg": msg}
            return {"ok": True, "msg": "Index Spotlight effacé : macOS le reconstruit en arrière-plan (de 30 min à quelques heures, "
                    "le Mac chauffe un peu et la recherche est incomplète pendant ce temps)."}
        return {"ok": False, "msg": "Outil inconnu."}
    finally:
        _tool_lock.release()


def startup_items() -> list[dict]:
    """Agents et démons lancés automatiquement (lecture seule)."""
    loaded, pids = set(), {}
    try:
        off = _disabled_labels()
    except Exception:  # noqa: BLE001
        off = set()
    try:
        for line in subprocess.run(["/bin/launchctl", "list"], capture_output=True, text=True, timeout=10).stdout.splitlines()[1:]:
            parts = line.split("\t")
            if len(parts) == 3:
                loaded.add(parts[2])
                if parts[0].isdigit():
                    pids[parts[2]] = int(parts[0])
    except Exception:  # noqa: BLE001
        pass
    items = []
    for d, scope in ((HOME / "Library/LaunchAgents", "ton compte"),
                     (Path("/Library/LaunchAgents"), "tous les comptes"),
                     (Path("/Library/LaunchDaemons"), "système (root)")):
        try:
            files = sorted(d.glob("*.plist"))
        except OSError:
            continue
        for f in files:
            try:
                with open(f, "rb") as fh:
                    pl = plistlib.load(fh)
            except Exception:  # noqa: BLE001
                pl = {}
            label = pl.get("Label") or f.stem
            prog = pl.get("Program") or " ".join(map(str, pl.get("ProgramArguments") or []))
            when = []
            if pl.get("RunAtLoad"):
                when.append("à l'ouverture de session")
            if pl.get("StartCalendarInterval"):
                sci = pl["StartCalendarInterval"]
                sci = sci[0] if isinstance(sci, list) and sci else sci
                if isinstance(sci, dict) and "Hour" in sci:
                    when.append(f"chaque jour à {sci['Hour']:02d}:{sci.get('Minute', 0):02d}")
                else:
                    when.append("à heures fixes")
            if pl.get("StartInterval"):
                when.append(f"toutes les {int(pl['StartInterval']) // 60 or 1} min")
            if pl.get("KeepAlive"):
                when.append("en permanence")
            items.append({"label": label, "scope": scope, "program": prog[:160], "path": str(f),
                          "when": ", ".join(when) or "à la demande", "loaded": label in loaded,
                          "disabled": bool(pl.get("Disabled")) or label in off, "pid": pids.get(label)})
    rss = {r["pid"]: r for r in ps_table()} if pids else {}
    for it in items:
        r = rss.get(it["pid"])
        it["rss"], it["cpu"] = (r["rss"], r["cpu"]) if r else (None, None)
    items.sort(key=lambda i: -(i["rss"] or 0))
    return items


# ------------------------------------------------------------------ batterie et fluidité
# Ce qui rend vraiment de la fluidité sur un Mac 8 Go : fermer les applis lourdes qu'on n'utilise
# pas (leur mémoire est rendue tout de suite). La purge ne vide que le cache disque : gain
# visible mais temporaire, macOS le reremplit. Les deux sont mesurés avant/après.
BOOST_MIN_RSS = 150 * 1024 ** 2   # 150 Mo


def boost_candidates() -> list[dict]:
    """Applis lourdes et au repos : pas au premier plan, moins de 2 % de processeur, plus de 150 Mo."""
    _apps_cache["ts"] = 0
    out = []
    for a in apps_and_procs()["apps"]:
        if not a["quittable"] or a["active"] or a["rss"] < BOOST_MIN_RSS:
            continue
        out.append({"pid": a["pid"], "name": a["name"], "rss": a["rss"], "cpu": a["cpu"],
                    "idle": a["cpu"] < 2.0})
    out.sort(key=lambda x: (not x["idle"], -x["rss"]))
    return out


def lowpower_state() -> dict:
    """Mode Économie d'énergie de macOS, séparé sur batterie et sur secteur (pmset -g custom)."""
    st = {"battery": None, "ac": None}
    try:
        out = subprocess.run(["/usr/bin/pmset", "-g", "custom"], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.TimeoutExpired):
        return st
    cur = None
    for line in out.splitlines():
        if line.startswith("Battery Power"):
            cur = "battery"
        elif line.startswith("AC Power"):
            cur = "ac"
        elif cur and line.strip().startswith("lowpowermode"):
            try:
                st[cur] = int(line.split()[1]) == 1
            except (IndexError, ValueError):
                pass
    return st


def set_lowpower(scope: str, on: bool) -> dict:
    flag = {"battery": "-b", "ac": "-c", "all": "-a"}.get(scope)
    if not flag:
        return {"ok": False, "msg": "Choix inconnu."}
    where = {"battery": "sur batterie", "ac": "sur secteur", "all": "tout le temps"}[scope]
    ok, msg = _admin(f"/usr/bin/pmset {flag} lowpowermode {1 if on else 0}",
                     f"Auspex veut {'activer' if on else 'couper'} le mode Économie d'énergie {where}.", timeout=180)
    if not ok:
        return {"ok": False, "msg": msg}
    return {"ok": True, "msg": f"Économie d'énergie {'activée' if on else 'coupée'} {where}.", "state": lowpower_state()}


def charge_limit() -> int | None:
    """Limite de charge réglée dans Réglages Système → Batterie (macOS 26.4 et plus), en lecture seule.
    Format interne d'Apple (non documenté) : si on ne le reconnaît pas, on renvoie None."""
    import plistlib
    try:
        with open("/Library/Preferences/com.apple.powerd.charging.plist", "rb") as f:
            d = plistlib.load(f)
        objs = plistlib.loads(d["policies"]).get("$objects", [])
    except Exception:  # noqa: BLE001
        return None
    for o in objs:
        if isinstance(o, dict) and "soclimit" in o and not o.get("terminated"):
            r = o.get("reason")
            name = objs[r.data] if hasattr(r, "data") and r.data < len(objs) else None
            if name == "manualChargeLimit":
                try:
                    v = int(o["soclimit"])
                except (TypeError, ValueError):
                    return None
                return v if 50 <= v <= 100 else None
    return 100


_boost_lock = threading.Lock()


def boost(pids: list[int], do_purge: bool, pressure_now) -> dict:
    """Ferme (normalement) les applis choisies, puis purge si demandé ; mesure avant/après."""
    if not _boost_lock.acquire(blocking=False):
        return {"ok": False, "msg": "Déjà en cours."}
    try:
        before = vm_snapshot()
        p_before = pressure_now()
        allowed = {c["pid"]: c for c in boost_candidates()}
        closed, refused = [], []
        for pid in pids[:20]:
            c = allowed.get(pid)
            if not c:
                refused.append(pid)
                continue
            ok, _ = quit_app(pid, False)
            (closed if ok else refused).append(c["name"] if ok else pid)
        if closed:
            time.sleep(4)   # le temps que les applis se ferment vraiment
        purged = None
        if do_purge:
            r = purge()
            purged = r.get("ok")
            if not r.get("ok"):
                purged = r.get("msg")
        time.sleep(1)
        after = vm_snapshot()
        return {"ok": True, "closed": closed, "refused": refused, "purged": purged,
                "freed": after["free"] - before["free"], "before": before, "after": after,
                "pressure_before": p_before, "pressure_after": pressure_now()}
    finally:
        _boost_lock.release()


# ------------------------------------------------------------------ processus WebKit d'une appli (onglets Safari, Mail…)
def webkit_owners() -> dict[int, str]:
    """pid → nom de l'appli propriétaire, pour les processus WebKit (« Contenu web Safari », « Safari Networking »…).

    Ces processus vivent hors du paquet de l'appli : sans ça, Safari paraît léger alors que ses onglets pèsent lourd.
    """
    out, name = {}, None
    try:
        txt = subprocess.run(["/usr/bin/lsappinfo", "list"], capture_output=True, text=True, timeout=5).stdout
    except Exception:  # noqa: BLE001
        return out
    for line in txt.splitlines():
        m = re.match(r'\s*\d+\) "(.+?)" ASN', line)
        if m:
            name = m.group(1); continue
        m = re.search(r"\bpid = (\d+)", line)
        if m and name:
            for pat in (r"^Contenu web (.+)$", r"^(.+?) Web Content$", r"^(.+?) Networking$", r"^(.+?) Graphics and Media$",
                        r"^(.+?) Réseau$", r"^(.+?) Graphismes et multimédia$"):
                mm = re.match(pat, name)
                if mm:
                    out[int(m.group(1))] = mm.group(1); break
            name = None
    return out


# ------------------------------------------------------------------ onglets des navigateurs
# Lus seulement quand on clique (macOS demande alors une fois l'autorisation de piloter le navigateur).
# On ne lance jamais un navigateur fermé : « application id … is running » est vérifié avant.
JXA_TABS = r"""
function run(argv) {
  var out = [];
  [["Safari", "com.apple.Safari"], ["Google Chrome", "com.google.Chrome"]].forEach(function (b) {
    var app;
    try { app = Application(b[1]); if (!app.running()) return; } catch (e) { return; }
    try {
      var wins = app.windows();
      for (var w = 0; w < wins.length; w++) {
        var tabs = [];
        try { tabs = wins[w].tabs(); } catch (e) { continue; }   // fenêtre sans onglets (réglages, téléchargements…)
        for (var t = 0; t < tabs.length; t++) {
          var title = "", url = "";
          try { title = b[0] === "Safari" ? tabs[t].name() : tabs[t].title(); } catch (e) {}
          try { url = tabs[t].url() || ""; } catch (e) {}
          out.push({browser: b[0], w: w + 1, t: t + 1, title: String(title).slice(0, 200), url: String(url).slice(0, 500)});
        }
      }
    } catch (e) { out.push({browser: b[0], error: String(e).slice(0, 200)}); }
  });
  return JSON.stringify(out);
}
"""
JXA_CLOSE_TAB = r"""
function run(argv) {
  var id = argv[0] === "Safari" ? "com.apple.Safari" : "com.google.Chrome";
  var app = Application(id); if (!app.running()) return "fermé";
  var tab = app.windows[+argv[1] - 1].tabs[+argv[2] - 1];
  if ((tab.url() || "") !== argv[3]) return "changé";   // l'onglet a bougé depuis la lecture : on ne ferme rien
  tab.close();
  return "ok";
}
"""


def browser_tabs() -> list[dict]:
    import json
    try:
        return json.loads(_jxa(JXA_TABS, timeout=20) or "[]")
    except Exception:  # noqa: BLE001
        return []


def close_tab(browser: str, w: int, t: int, url: str) -> tuple[bool, str]:
    if browser not in ("Safari", "Google Chrome"):
        return False, "Navigateur inconnu."
    res = _jxa(JXA_CLOSE_TAB, browser, str(int(w)), str(int(t)), url, timeout=10)
    if res == "ok":
        return True, "Onglet fermé."
    if res == "changé":
        return False, "Les onglets ont changé depuis la lecture : actualise la liste."
    return False, f"Fermeture refusée ({res})."


# ------------------------------------------------------------------ éléments d'ouverture : désactiver / réactiver
JXA_LOGIN_ITEMS = r"""
function run() {
  try { var se = Application("System Events"); var li = se.loginItems();
        return JSON.stringify(li.map(function (x) { return {name: x.name(), path: String(x.path() || ""), hidden: !!x.hidden()}; })); }
  catch (e) { return "[]"; }
}
"""


def login_items() -> list[dict]:
    import json
    try:
        return json.loads(_jxa(JXA_LOGIN_ITEMS, timeout=15) or "[]")
    except Exception:  # noqa: BLE001
        return []


def _disabled_labels() -> set[str]:
    out = subprocess.run(["/bin/launchctl", "print-disabled", f"gui/{os.getuid()}"], capture_output=True, text=True, timeout=10).stdout
    return {m.group(1) for m in re.finditer(r'"([^"]+)" => (?:disabled|true)', out)}


def toggle_agent(label: str, enable: bool) -> tuple[bool, str]:
    """Coupe ou relance un agent de ton compte (réversible : rien n'est supprimé, macOS garde juste « désactivé »)."""
    items = {i["label"]: i for i in startup_items()}
    it = items.get(label)
    if not it:
        return False, "Élément introuvable."
    if it["scope"] == "système (root)":
        return False, "C'est un service système : il faut les droits administrateur. Passe par Réglages Système → Ouverture."
    dom = f"gui/{os.getuid()}"
    run = lambda *a: subprocess.run(["/bin/launchctl", *a], capture_output=True, text=True, timeout=15)
    if enable:
        run("enable", f"{dom}/{label}")
        r = run("bootstrap", dom, it["path"])
        return True, f"{label} réactivé." + ("" if r.returncode == 0 else " Il démarrera à la prochaine ouverture de session.")
    run("disable", f"{dom}/{label}")
    run("bootout", f"{dom}/{label}")
    return True, f"{label} désactivé : il ne se lancera plus. Tu peux le réactiver ici à tout moment."


# ------------------------------------------------------------------ réseau par appli (comme Stats / iStat Menus)
# « nettop -L 1 » donne les octets échangés par chaque processus depuis son lancement (0,03 s, sans droits).
# Le débit vient de l'écart entre deux appels : la page Réseau interroge toutes les 3 s, et seulement quand elle est visible.
_net_prev: dict = {"t": 0.0, "rows": {}}
_net_lock = threading.Lock()


def _nettop() -> dict[int, tuple[str, int, int]]:
    out = subprocess.run(["/usr/bin/nettop", "-P", "-L", "1", "-n", "-x", "-J", "bytes_in,bytes_out"],
                         capture_output=True, text=True, timeout=10).stdout
    rows = {}
    for ln in out.splitlines()[1:]:
        parts = ln.split(",")
        if len(parts) < 3:
            continue
        name, _, pid = parts[0].rpartition(".")
        try:
            rows[int(pid)] = (name, int(parts[1] or 0), int(parts[2] or 0))
        except ValueError:
            continue
    return rows


def _iface_totals() -> dict:
    """Octets reçus / envoyés par l'interface principale depuis le démarrage (netstat, sans droits)."""
    out = subprocess.run(["/usr/sbin/netstat", "-ibn"], capture_output=True, text=True, timeout=5).stdout
    best = None
    for ln in out.splitlines()[1:]:
        p = ln.split()
        if len(p) == 11 and p[2].startswith("<Link#") and not p[0].startswith(("lo", "gif", "stf", "anpi", "ap", "awdl", "llw", "bridge", "utun")):
            try:
                ib, ob = int(p[6]), int(p[9])
            except ValueError:
                continue
            if best is None or ib > best["in"]:
                best = {"iface": p[0], "in": ib, "out": ob}
    return best or {}


def net_details() -> dict:
    dns = []
    try:
        for ln in subprocess.run(["/usr/sbin/scutil", "--dns"], capture_output=True, text=True, timeout=5).stdout.splitlines():
            m = re.search(r"nameserver\[\d+\]\s*:\s*(\S+)", ln)
            if m and m.group(1) not in dns:
                dns.append(m.group(1))
    except Exception:  # noqa: BLE001
        pass
    tot = _iface_totals()
    ip = ""
    if tot.get("iface"):
        ip = subprocess.run(["/usr/sbin/ipconfig", "getifaddr", tot["iface"]], capture_output=True, text=True, timeout=5).stdout.strip()
    return {"dns": dns[:3], "ip": ip, **tot}


def net_by_app() -> dict:
    now = time.time()
    rows = _nettop()
    owners = webkit_owners()
    with _net_lock:
        prev, dt = _net_prev["rows"], now - _net_prev["t"]
        _net_prev.update(t=now, rows=rows)
    agg: dict[str, dict] = {}
    for pid, (name, bi, bo) in rows.items():
        nm = "Auspex" if pid == os.getpid() else owners.get(pid) or name
        a = agg.setdefault(nm, {"name": nm, "in_bps": 0.0, "out_bps": 0.0, "in": 0, "out": 0})
        a["in"] += bi; a["out"] += bo
        p = prev.get(pid)
        if p and 0 < dt < 30:
            a["in_bps"] += max(0, bi - p[1]) / dt
            a["out_bps"] += max(0, bo - p[2]) / dt
    apps = sorted(agg.values(), key=lambda a: -(a["in_bps"] + a["out_bps"] + (a["in"] + a["out"]) * 1e-9))
    return {"ready": bool(prev) and 0 < dt < 30, "apps": [a for a in apps if a["in"] + a["out"] > 0][:10], **net_details()}


# ------------------------------------------------------------------ explorer un dossier (comme DaisyDisk), lecture seule
def _map_roots() -> list[Path]:
    return [HOME / rel for rel, _ in MAP_HOME + MAP_LIBRARY] + [Path("/Applications")]


def _allowed_folder(p: str) -> Path | None:
    """Seulement sous un dossier de la carte, sans lien symbolique qui sortirait de là."""
    try:
        real = Path(os.path.expanduser(p)).resolve()
    except (OSError, RuntimeError):
        return None
    for r in _map_roots():
        try:
            rr = r.resolve()
        except OSError:
            continue
        if real == rr or rr in real.parents:
            return real if real.is_dir() else None
    return None


def folder_children(p: str) -> dict:
    real = _allowed_folder(p)
    if not real:
        return {"ok": False, "msg": "Dossier non autorisé."}
    deadline = time.time() + 20
    items, files_size, files_n = [], 0, 0
    try:
        entries = list(os.scandir(real))
    except OSError as e:
        return {"ok": False, "msg": f"Lecture impossible ({e.strerror})."}
    for e in entries:
        try:
            st = e.stat(follow_symlinks=False)
        except OSError:
            continue
        if stat.S_ISDIR(st.st_mode):
            items.append({"name": e.name, "dir": not e.name.endswith((".app", ".photoslibrary", ".bundle")),
                          "size": tree_size(Path(e.path), deadline)})
        else:
            files_size += st.st_blocks * 512; files_n += 1
            items.append({"name": e.name, "dir": False, "size": st.st_blocks * 512})
    items.sort(key=lambda x: -x["size"])
    shown = items[:12]
    rest = sum(x["size"] for x in items[12:])
    home = str(HOME)
    disp = str(real).replace(home, "~", 1) if str(real).startswith(home) else str(real)
    return {"ok": True, "path": disp, "items": shown, "rest": rest, "rest_n": max(0, len(items) - 12),
            "partial": time.time() > deadline}


def reveal_folder_item(p: str) -> bool:
    real = _allowed_folder(str(Path(os.path.expanduser(p)).parent))
    if not real:
        return False
    target = real / Path(p).name
    if not target.exists():
        return False
    subprocess.run(["/usr/bin/open", "-R", str(target)], timeout=10)
    return True
