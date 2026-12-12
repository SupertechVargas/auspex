"""
Auspex — désinstalleur : une appli et les fichiers qu'elle a laissés dans ~/Library.

Règles de sûreté :
  - le navigateur n'envoie que des identifiants ; les chemins restent côté serveur ;
  - une appli n'est retenue que si c'est un .app posé directement dans /Applications ou
    ~/Applications, pas un lien, pas une appli Apple, pas Auspex ;
  - un reste n'est retenu que si son nom correspond EXACTEMENT à l'identifiant de l'appli
    (com.editeur.appli) ou à son nom : jamais de recherche approximative ;
  - tout part à la Corbeille (récupérable), et l'appli doit être fermée.
"""
from __future__ import annotations

import os
import plistlib
import re
import threading
from pathlib import Path

import actions

HOME = Path.home()
APP_DIRS = [Path("/Applications"), HOME / "Applications"]
NEVER = {"io.github.supertechvargas.auspex"}
BID_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{1,150}")
NAME_RE = re.compile(r"[^/:*?\[\]\x00-\x1f]{1,120}")

# (dossier sous ~/Library, comment le nom est formé, libellé)
LEFTOVER_RULES = [
    ("Application Support", "id|name|id.*", "Données"),
    ("Caches", "id|name|id.*", "Cache"),
    ("HTTPStorages", "id", "Cache réseau"),
    ("WebKit", "id", "Données web"),
    ("Logs", "id|name", "Journaux"),
    ("Saved Application State", "id.savedState", "État des fenêtres"),
    ("Preferences", "id.plist", "Réglages"),
    ("Preferences/ByHost", "id.*.plist", "Réglages (cet ordinateur)"),
    ("Cookies", "id.binarycookies", "Cookies"),
    ("Containers", "id", "Conteneur"),
    ("Application Scripts", "id", "Scripts"),
    ("LaunchAgents", "id*.plist", "Lancement automatique"),
]


class Uninstaller:
    def __init__(self):
        self.lock = threading.Lock()
        self.apps: dict[str, dict] = {}     # id court -> infos (dont le chemin)
        self.items: dict[str, dict] = {}    # id court -> {"path", "app"}
        self._n = 0

    def _new_id(self, prefix: str) -> str:
        self._n += 1
        return f"{prefix}{self._n}"

    # ------------------------------------------------------------ liste des applis
    @staticmethod
    def _info(app: Path) -> dict | None:
        try:
            if app.is_symlink() or not app.is_dir() or app.suffix != ".app":
                return None
            with open(app / "Contents/Info.plist", "rb") as f:
                pl = plistlib.load(f)
        except Exception:  # noqa: BLE001
            return None
        bid = pl.get("CFBundleIdentifier") or ""
        # L'identifiant et le nom viennent de l'appli elle-même : on refuse tout ce qui pourrait
        # sortir d'un dossier (« .. », « / ») ou servir de motif (« * », « [ »).
        if not isinstance(bid, str) or not BID_RE.fullmatch(bid) or ".." in bid:
            return None
        if bid.startswith("com.apple.") or bid in NEVER:
            return None
        name = pl.get("CFBundleDisplayName") or pl.get("CFBundleName") or app.stem
        if not isinstance(name, str) or not NAME_RE.fullmatch(name) or name.strip(". ") == "":
            name = app.stem if NAME_RE.fullmatch(app.stem) else bid
        return {"bundle": bid, "name": name,
                "version": pl.get("CFBundleShortVersionString") or "", "store": (app / "Contents/_MASReceipt").exists()}

    def list_apps(self) -> list[dict]:
        running = {a.get("id") for a in actions.list_gui_apps()}
        out = []
        with self.lock:
            self.apps.clear()
            for d in APP_DIRS:
                try:
                    entries = sorted(d.iterdir())
                except OSError:
                    continue
                for app in entries:
                    info = self._info(app)
                    if not info:
                        continue
                    aid = self._new_id("a")
                    self.apps[aid] = {**info, "path": str(app)}
                    out.append({"id": aid, **info, "where": str(d).replace(str(HOME), "~"),
                                "running": info["bundle"] in running})
        out.sort(key=lambda a: a["name"].lower())
        return out

    # ------------------------------------------------------------ restes d'une appli
    def _candidates(self, bid: str, name: str) -> list[tuple[Path, str]]:
        lib = HOME / "Library"
        found: list[tuple[Path, str]] = []
        for sub, form, label in LEFTOVER_RULES:
            base = lib / sub
            names = []
            for f in form.split("|"):
                if f == "id":
                    names.append(bid)
                elif f == "name":
                    names.append(name)
                else:
                    names.append(f.replace("id", bid, 1))
            for n in names:
                if "*" in n:
                    try:
                        hits = sorted(base.glob(n))
                    except OSError:
                        hits = []
                else:
                    hits = [base / n]
                for p in hits:
                    if os.path.lexists(p) and not p.is_symlink():
                        found.append((p, label))
        # Group Containers : <équipe>.<identifiant>, ex. UBF8T346G9.com.editeur.appli
        try:
            for p in (lib / "Group Containers").iterdir():
                if p.name.endswith("." + bid):
                    found.append((p, "Conteneur partagé"))
        except OSError:
            pass
        seen, uniq = set(), []
        for p, label in found:
            if p not in seen:
                seen.add(p)
                uniq.append((p, label))
        return uniq

    @staticmethod
    def _suggestions(bid: str, name: str, already: set) -> list[tuple[Path, str]]:
        """Dossiers au nom proche (ex. « Mon Appli » pour mon-appli) : proposés, jamais cochés d'office."""
        word = name.replace("-", " ").split()[0].lower() if name.split() else ""
        parts = bid.split(".")
        vendor = parts[1].lower() if len(parts) > 2 else ""
        out = []
        for sub in ("Application Support", "Caches"):
            try:
                entries = list((HOME / "Library" / sub).iterdir())
            except OSError:
                continue
            for p in entries:
                n = p.name.lower()
                if p in already or p.is_symlink() or n.startswith("com.apple."):
                    continue
                if (len(word) >= 3 and (n == word or n.startswith(word + " ") or n.startswith(word + "-"))) or \
                   (len(vendor) >= 3 and n == vendor):
                    out.append((p, "À vérifier : nom proche" + (" (dossier de l'éditeur, peut servir à d'autres applis)" if n == vendor else "")))
        return out

    def inspect(self, aid: str) -> dict:
        with self.lock:
            app = self.apps.get(aid)
        if not app:
            return {"ok": False, "msg": "Appli inconnue : actualise la liste."}
        app_path = Path(app["path"])
        rows = [{"path": app_path, "label": "Application", "kind": "app"}]
        cands = self._candidates(app["bundle"], app["name"])
        rows += [{"path": p, "label": lab, "kind": "left"} for p, lab in cands]
        rows += [{"path": p, "label": lab, "kind": "maybe"}
                 for p, lab in self._suggestions(app["bundle"], app["name"], {p for p, _ in cands})]
        out, total = [], 0
        with self.lock:
            for r in rows:
                p = r["path"]
                # Conteneurs d'autres applis : ne pas fouiller dedans (macOS demanderait une autorisation).
                size = None if "Containers" in p.parts else actions.tree_size(p, deadline=None)
                iid = self._new_id("u")
                self.items[iid] = {"path": str(p), "app": aid, "kind": r["kind"]}
                total += size or 0
                out.append({"id": iid, "label": r["label"], "kind": r["kind"], "size": size,
                            "path": str(p).replace(str(HOME), "~", 1)})
        return {"ok": True, "app": {k: app[k] for k in ("name", "bundle", "version", "store")},
                "items": out, "total": total}

    # ------------------------------------------------------------ mise à la Corbeille
    def _valid(self, it: dict) -> Path | None:
        p = Path(it["path"])
        if p.is_symlink() or not os.path.lexists(p):
            return None
        if it["kind"] == "app":
            if p.parent not in APP_DIRS or p.suffix != ".app" or not self._info(p):
                return None
            return p
        lib = HOME / "Library"
        return p if lib in p.parents and actions.safe_target(p) else None

    def remove(self, aid: str, ids: list[str]) -> dict:
        with self.lock:
            app = self.apps.get(aid)
            chosen = [(i, self.items.get(i)) for i in ids]
        if not app:
            return {"ok": False, "msg": "Appli inconnue : actualise la liste."}
        running = {a.get("id") for a in actions.list_gui_apps()}
        if app["bundle"] in running:
            return {"ok": False, "msg": f"{app['name']} est ouverte : quitte-la d'abord."}
        paths, kept = [], []
        for i, it in chosen:
            if not it or it["app"] != aid:
                continue
            p = self._valid(it)
            if p:
                paths.append((i, p))
            else:
                kept.append(i)
        res = actions.trash_paths([p for _, p in paths])
        done = [i for (i, _), ok in zip(paths, res) if ok]
        failed = [str(p).replace(str(HOME), "~", 1) for (_, p), ok in zip(paths, res) if not ok]
        with self.lock:
            for i in done:
                self.items.pop(i, None)
        msg = f"{len(done)} élément(s) mis à la Corbeille."
        if failed:
            msg += (" macOS a refusé : " + ", ".join(failed[:3]) +
                    (" (appli installée par l'App Store ou par un administrateur : glisse-la dans la Corbeille depuis le Finder, il demandera ton mot de passe)."
                     if any(f.endswith(".app") for f in failed) else "."))
        return {"ok": bool(done) and not failed, "msg": msg, "done": done}
