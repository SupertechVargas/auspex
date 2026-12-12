"""Journal d'erreurs d'Auspex, lisible : une ligne par erreur, avec l'heure et la partie concernée.

Écrit dans logs/errors.log (200 Ko au plus, l'ancien est gardé en errors.old.log). Une même erreur
répétée en boucle n'est notée qu'une fois toutes les 10 minutes, pour ne pas remplir le disque.
"""
from __future__ import annotations

import sys
import threading
import time
import traceback
from pathlib import Path

_path: Path | None = None
_lock = threading.Lock()
_seen: dict[str, float] = {}
MAX = 200_000


def setup(log_dir: Path) -> None:
    global _path
    _path = Path(log_dir) / "errors.log"

    def hook(args):
        report(f"fil {args.thread.name if args.thread else '?'}", args.exc_value)
    threading.excepthook = hook
    old = sys.excepthook

    def main_hook(t, v, tb):
        report("programme principal", v)
        old(t, v, tb)
    sys.excepthook = main_hook


def report(where: str, exc: BaseException | None, detail: str = "") -> None:
    if _path is None or exc is None:
        return
    tb = traceback.extract_tb(exc.__traceback__)
    at = f"{Path(tb[-1].filename).name}:{tb[-1].lineno}" if tb else "?"
    msg = f"{type(exc).__name__}: {exc}"[:300]
    key = f"{where}|{at}|{type(exc).__name__}"
    now = time.time()
    with _lock:
        if now - _seen.get(key, 0) < 600:
            return
        _seen[key] = now
        try:
            if _path.exists() and _path.stat().st_size > MAX:
                _path.replace(_path.with_name("errors.old.log"))
            with _path.open("a", encoding="utf-8") as f:
                f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} · {where} · {msg} ({at}){' · ' + detail if detail else ''}\n")
        except OSError:
            pass


def recent(n: int = 30) -> list[str]:
    if _path is None or not _path.exists():
        return []
    try:
        return _path.read_text(encoding="utf-8", errors="replace").splitlines()[-n:][::-1]
    except OSError:
        return []
