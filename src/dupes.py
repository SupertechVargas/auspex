"""
Auspex — doublons dans tes dossiers personnels.

Méthode (fiable) : même taille → même empreinte des 64 premiers et 64 derniers Ko → même empreinte
complète (BLAKE2b sur tout le fichier). Seuls des fichiers identiques octet pour octet sont groupés.

Garde-fous :
  - fichiers iCloud non téléchargés ignorés (les lire les téléchargerait) ;
  - liens symboliques, paquets (.app, bibliothèques Photos/Musique) et dossiers cachés ignorés ;
  - une copie de chaque groupe est marquée « à garder » : actions.Scanner ne la propose jamais.
"""
from __future__ import annotations

import hashlib
import os
import stat
import time
from pathlib import Path

HOME = Path.home()
ROOTS = ["Desktop", "Documents", "Downloads", "Movies", "Music", "Pictures"]
SKIP_SUFFIX = (".app", ".photoslibrary", ".musiclibrary", ".tvlibrary", ".imovielibrary", ".fcpbundle",
               ".photolibrary", ".aplibrary", ".bundle", ".framework", ".git")
MIN_DUP = 1 * 1024 * 1024          # doublons : à partir de 1 Mo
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


def find_groups() -> list[dict]:
    """Groupes de fichiers identiques : [{"size", "files": [{"path", "name", "keep"}]}], les plus lourds d'abord."""
    deadline = time.time() + 120
    by_size: dict[int, list[Path]] = {}
    mtime: dict[Path, float] = {}
    for r in ROOTS:
        for dirpath, dirnames, filenames in os.walk(HOME / r, onerror=lambda e: None):
            if time.time() > deadline:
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
                by_size.setdefault(st.st_size, []).append(p)
                mtime[p] = st.st_mtime
    groups = []
    for size, paths in by_size.items():
        if len(paths) < 2:
            continue
        if time.time() > deadline:
            break
        # empreinte partielle d'abord, complète seulement pour celles qui se ressemblent
        for same in _alike(paths, lambda p: _partial(p, size)):
            for g in _alike(same, lambda p: _full(p, deadline)):
                g.sort(key=mtime.get)          # la plus ancienne copie est proposée comme « à garder »
                groups.append({"size": size, "files": [
                    {"path": str(p).replace(str(HOME), "~", 1), "name": p.name, "keep": j == 0} for j, p in enumerate(g)]})
    groups.sort(key=lambda g: -g["size"] * (len(g["files"]) - 1))
    return groups[:200]


def _alike(paths: list[Path], digest) -> list[list[Path]]:
    """Regroupe les fichiers de même empreinte (groupes d'au moins deux)."""
    by: dict[bytes, list[Path]] = {}
    for p in paths:
        h = digest(p)
        if h:
            by.setdefault(h, []).append(p)
    return [g for g in by.values() if len(g) > 1]
