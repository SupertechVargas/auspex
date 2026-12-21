"""
Auspex — doublons dans tes dossiers personnels.

Méthode (fiable) : même taille → même empreinte des 64 premiers et 64 derniers Ko → même empreinte
complète (BLAKE2b sur tout le fichier). Seuls des fichiers identiques octet pour octet sont groupés.

Garde-fous :
  - fichiers iCloud non téléchargés ignorés (les lire les téléchargerait) ;
  - liens symboliques, paquets (.app, bibliothèques Photos/Musique) et dossiers cachés ignorés ;
  - une copie de chaque groupe est marquée « à garder » : actions.Scanner ne la propose jamais.

Mémoire des empreintes : un fichier dont la taille et la date n'ont pas changé n'est pas relu.
Mode « gentle » (tâche de fond) : pauses entre les lectures pour ne pas peser sur le Mac.
"""
from __future__ import annotations

import fcntl
import hashlib
import json
import os
import stat
import struct
import time
from pathlib import Path

HOME = Path.home()
ROOTS = ["Desktop", "Documents", "Downloads", "Movies", "Music", "Pictures"]
SKIP_SUFFIX = (".app", ".photoslibrary", ".musiclibrary", ".tvlibrary", ".imovielibrary", ".fcpbundle",
               ".photolibrary", ".aplibrary", ".bundle", ".framework", ".git")
MIN_DUP = 1 * 1024 * 1024          # doublons : à partir de 1 Mo
SF_DATALESS = 0x40000000           # fichier iCloud non téléchargé

_cfg = {"min": MIN_DUP, "cache": None}


def configure(min_bytes: int = MIN_DUP, cache: Path | None = None):
    """Seuil de taille (réglage) et fichier de mémoire des empreintes."""
    _cfg["min"] = max(1, int(min_bytes))
    _cfg["cache"] = cache


def _load_cache() -> dict:
    try:
        d = json.loads(_cfg["cache"].read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError, AttributeError):
        return {}


def _save_cache(c: dict, seen: set):
    if not _cfg["cache"]:
        return
    c = {k: v for k, v in c.items() if k in seen}
    try:
        _cfg["cache"].parent.mkdir(parents=True, exist_ok=True)
        tmp = _cfg["cache"].with_suffix(".tmp")
        tmp.write_text(json.dumps(c), encoding="utf-8")
        os.replace(tmp, _cfg["cache"])
    except OSError:
        pass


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


def _full(p: Path, deadline: float, gentle: bool = False) -> bytes | None:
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
                if gentle:
                    time.sleep(0.004)      # ~200 Mo/s au plus : le Mac reste fluide
    except OSError:
        return None
    return h.digest()


F_LOG2PHYS_EXT = 65   # <fcntl.h> de macOS : où se trouve physiquement le début du fichier


def _first_block(p: Path) -> int | None:
    """Adresse sur le disque du premier bloc. Deux clones APFS non modifiés ont la même : les jeter ne libère rien."""
    try:
        with p.open("rb") as f:
            r = fcntl.fcntl(f.fileno(), F_LOG2PHYS_EXT, struct.pack("=Iqq", 0, 4096, 0))
        off = struct.unpack("=Iqq", r)[2]
        return off if off > 0 else None
    except (OSError, struct.error):
        return None


def _distinct(paths: list[Path]) -> list[Path]:
    """Une seule entrée par emplacement réel : les clones d'un même fichier ne comptent pas comme doublons."""
    seen: set = set()
    out = []
    for p in paths:
        where = _first_block(p)
        if where is None or where not in seen:
            out.append(p)
        seen.add(where)
    return out


def find_groups(gentle: bool = False) -> list[dict]:
    """Groupes de fichiers identiques : [{"size", "files": [{"path", "name", "keep"}]}], les plus lourds d'abord."""
    deadline = time.time() + (1800 if gentle else 120)
    min_size = _cfg["min"]
    cache = _load_cache()
    seen: set = set()
    inodes: set = set()          # liens physiques : le même fichier sous deux noms
    by_size: dict[int, list[Path]] = {}
    mtime: dict[Path, float] = {}
    mtime_ns: dict[Path, int] = {}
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
                if not stat.S_ISREG(st.st_mode) or st.st_flags & SF_DATALESS or st.st_size < min_size:
                    continue
                if (st.st_dev, st.st_ino) in inodes:
                    continue
                inodes.add((st.st_dev, st.st_ino))
                by_size.setdefault(st.st_size, []).append(p)
                mtime[p] = st.st_mtime
                mtime_ns[p] = st.st_mtime_ns
    groups = []
    for size, paths in by_size.items():
        if len(paths) < 2:
            continue
        if time.time() > deadline:
            break
        # empreinte partielle d'abord, complète seulement pour celles qui se ressemblent
        def digest(kind, fn):
            def get(p):
                key = str(p)
                e = cache.get(key)
                if not (isinstance(e, dict) and e.get("s") == size and e.get("m") == mtime_ns[p]):
                    e = cache[key] = {"s": size, "m": mtime_ns[p]}
                if kind not in e:
                    h = fn(p)
                    if h is None:
                        return None
                    e[kind] = h.hex()
                seen.add(key)
                return bytes.fromhex(e[kind])
            return get
        for same in _alike(paths, digest("p", lambda p: _partial(p, size))):
            for g in _alike(same, digest("f", lambda p: _full(p, deadline, gentle))):
                g = _distinct(sorted(g, key=mtime.get))
                if len(g) < 2:
                    continue          # la plus ancienne copie est proposée comme « à garder »
                groups.append({"size": size, "files": [
                    {"path": str(p).replace(str(HOME), "~", 1), "name": p.name, "keep": j == 0} for j, p in enumerate(g)]})
    _save_cache(cache, seen)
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
