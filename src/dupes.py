"""
Auspex — doublons et gros fichiers oubliés dans tes dossiers personnels.

Méthode (fiable) : même taille → même empreinte des 64 premiers et 64 derniers Ko → même empreinte
complète (BLAKE2b sur tout le fichier). Seuls des fichiers identiques octet pour octet sont groupés.

Garde-fous :
  - fichiers iCloud non téléchargés ignorés (les lire les téléchargerait) ;
  - liens symboliques, paquets (.app, bibliothèques Photos/Musique) et dossiers cachés ignorés ;
  - une copie de chaque groupe est TOUJOURS gardée : le serveur refuse de tout jeter ;
  - mise à la Corbeille seulement, comme le reste d'Auspex.
"""
from __future__ import annotations

import hashlib
import os
import stat
import threading
import time
from pathlib import Path

import actions

HOME = Path.home()
ROOTS = ["Desktop", "Documents", "Downloads", "Movies", "Music", "Pictures"]
SKIP_SUFFIX = (".app", ".photoslibrary", ".musiclibrary", ".tvlibrary", ".imovielibrary", ".fcpbundle",
               ".photolibrary", ".aplibrary", ".bundle", ".framework", ".git")
MIN_DUP = 1 * 1024 * 1024          # doublons : à partir de 1 Mo
MIN_OLD = 100 * 1024 * 1024        # oubliés : à partir de 100 Mo
OLD_DAYS = 180                     # … et pas ouverts ni modifiés depuis 6 mois
SF_DATALESS = 0x40000000           # fichier iCloud non téléchargé


def _partial(p: Path, size: int) -> bytes | None:
    try:
        with p.open("rb") as f:
            a = f.read(65536)
            if size > 131072:
                f.seek(-65536, os.SEEK_END)
                a += f.read(65536)
        return hashlib.blake2b(a, digest_size=16).digest()
    except OSError:
        return None


def _full(p: Path, deadline: float) -> bytes | None:
    h = hashlib.blake2b(digest_size=32)
    try:
        with p.open("rb") as f:
            while True:
                if time.time() > deadline:
                    return None
                b = f.read(1 << 20)
                if not b:
                    break
                h.update(b)
    except OSError:
        return None
    return h.digest()


class DupeFinder:
    def __init__(self):
        self.lock = threading.Lock()
        self.state = {"running": False, "phase": "", "progress": 0.0, "done": False, "groups": [], "old": [],
                      "scanned": 0, "elapsed": 0, "partial": False}
        self.items: dict[str, dict] = {}   # id -> {"path", "group"}
        self._n = 0

    def status(self) -> dict:
        with self.lock:
            return dict(self.state)

    def start(self) -> bool:
        with self.lock:
            if self.state["running"]:
                return False
            self.state.update(running=True, done=False, progress=0.0, phase="Inventaire des fichiers")
        threading.Thread(target=self._run, daemon=True).start()
        return True

    def _id(self, path: Path, group: str | None) -> str:
        self._n += 1
        iid = f"d{self._n}"
        self.items[iid] = {"path": str(path), "group": group}
        return iid

    def _run(self):
        t0 = time.time()
        deadline = t0 + 120
        partial = False
        by_size: dict[int, list[Path]] = {}
        meta: dict[Path, os.stat_result] = {}
        old = []
        n = 0
        for r in ROOTS:
            root = HOME / r
            for dirpath, dirnames, filenames in os.walk(root, onerror=lambda e: None):
                if time.time() > deadline:
                    partial = True
                    break
                dirnames[:] = [d for d in dirnames if not d.startswith(".") and not d.lower().endswith(SKIP_SUFFIX)]
                for f in filenames:
                    if f.startswith("."):
                        continue
                    p = Path(dirpath) / f
                    try:
                        st = os.lstat(p)
                    except OSError:
                        continue
                    if not stat.S_ISREG(st.st_mode) or st.st_flags & SF_DATALESS or st.st_size < MIN_DUP:
                        continue
                    n += 1
                    by_size.setdefault(st.st_size, []).append(p)
                    meta[p] = st
                    last_use = max(st.st_atime, st.st_mtime)
                    if st.st_size >= MIN_OLD and time.time() - last_use > OLD_DAYS * 86400:
                        old.append((p, st, last_use))
            with self.lock:
                self.state.update(progress=0.3 * (ROOTS.index(r) + 1) / len(ROOTS), scanned=n)
        # Empreintes partielles puis complètes, seulement pour les tailles en double
        cands = [ps for ps in by_size.values() if len(ps) > 1]
        groups_raw = []
        total = max(1, len(cands))
        for i, ps in enumerate(cands):
            if time.time() > deadline:
                partial = True
                break
            with self.lock:
                self.state.update(phase="Comparaison du contenu", progress=0.3 + 0.7 * i / total)
            part: dict[bytes, list[Path]] = {}
            for p in ps:
                h = _partial(p, meta[p].st_size)
                if h:
                    part.setdefault(h, []).append(p)
            for same in part.values():
                if len(same) < 2:
                    continue
                full: dict[bytes, list[Path]] = {}
                for p in same:
                    h = _full(p, deadline)
                    if h:
                        full.setdefault(h, []).append(p)
                groups_raw += [g for g in full.values() if len(g) > 1]
        with self.lock:
            self.items.clear()
            groups = []
            for gi, g in enumerate(groups_raw):
                gid = f"g{gi}"
                # la plus ancienne copie est proposée comme « à garder »
                g.sort(key=lambda p: meta[p].st_mtime)
                files = [{"id": self._id(p, gid), "path": str(p).replace(str(HOME), "~", 1), "name": p.name,
                          "mtime": meta[p].st_mtime, "keep": j == 0} for j, p in enumerate(g)]
                size = meta[g[0]].st_size
                groups.append({"id": gid, "size": size, "waste": size * (len(g) - 1), "files": files})
            groups.sort(key=lambda g: -g["waste"])
            old.sort(key=lambda x: -x[1].st_size)
            olds = [{"id": self._id(p, None), "path": str(p).replace(str(HOME), "~", 1), "name": p.name,
                     "size": st.st_size, "last_use": lu} for p, st, lu in old[:40]]
            self.state.update(running=False, done=True, progress=1.0, phase="Terminé", groups=groups[:200], old=olds,
                              scanned=n, elapsed=round(time.time() - t0, 1), partial=partial,
                              waste=sum(g["waste"] for g in groups))

    def trash(self, ids: list[str]) -> dict:
        with self.lock:
            chosen = {i: self.items.get(i) for i in ids if i in self.items}
            # une copie de chaque groupe doit rester
            by_group: dict[str, int] = {}
            for it in self.items.values():
                if it["group"]:
                    by_group[it["group"]] = by_group.get(it["group"], 0) + 1
        sel_group: dict[str, int] = {}
        for it in chosen.values():
            if it["group"]:
                sel_group[it["group"]] = sel_group.get(it["group"], 0) + 1
        for g, k in sel_group.items():
            if k >= by_group.get(g, 0):
                return {"ok": False, "msg": "Refusé : garde au moins une copie de chaque fichier.", "done": []}
        paths = []
        for i, it in chosen.items():
            p = Path(it["path"])
            if actions.safe_target(p):
                paths.append((i, p))
        res = actions.trash_paths([p for _, p in paths])
        done = [i for (i, _), ok in zip(paths, res) if ok]
        with self.lock:
            for i in done:
                self.items.pop(i, None)
            st = self.state
            for g in st.get("groups", []):
                g["files"] = [f for f in g["files"] if f["id"] not in done]
            st["groups"] = [g for g in st.get("groups", []) if len(g["files"]) > 1]
            st["old"] = [o for o in st.get("old", []) if o["id"] not in done]
        failed = len(ids) - len(done)
        return {"ok": failed == 0, "done": done,
                "msg": f"{len(done)} fichier(s) mis à la Corbeille." + (f" {failed} refusé(s) par macOS." if failed else "")}
