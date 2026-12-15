"""
Rythme d'Auspex : rapide quand tu regardes, presque à l'arrêt sinon.

Auspex est « regardé » tant qu'une page est ouverte (fenêtre de l'app ou navigateur, via /stream).
Quinze secondes après la fermeture de la dernière page, toutes les boucles ralentissent :
capteurs toutes les 5 s au lieu de 1 s, réseau toutes les 10 s, ports toutes les 15 s, disque toutes les 30 s.
Les alertes et l'icône de la barre des menus continuent de fonctionner.
"""
from __future__ import annotations

import threading
import time

IDLE_AFTER = 15.0
_lock = threading.Lock()
_viewers = 0
_last_view = time.time()          # au démarrage, la fenêtre va s'ouvrir : on part en mode actif
_sleepers = [threading.Event()]   # réveillés quand on repasse en mode actif


def wake():
    """Une page est demandée : les boucles repartent tout de suite, avant même que le flux soit ouvert."""
    global _last_view
    with _lock:
        _last_view = time.time()
    for e in _sleepers:
        e.set()


def wake_with(event: threading.Event):
    """Réveille aussi cette boucle, qui attend sur son propre signal."""
    _sleepers.append(event)


def viewer_in():
    global _viewers
    with _lock:
        _viewers += 1
    wake()


def viewer_out():
    global _viewers, _last_view
    with _lock:
        _viewers = max(0, _viewers - 1)
        _last_view = time.time()


def idle() -> bool:
    with _lock:
        return _viewers == 0 and time.time() - _last_view > IDLE_AFTER


def every(active_s: float, idle_s: float) -> float:
    return idle_s if idle() else active_s


def sleep(active_s: float, idle_s: float):
    """Attend le temps voulu ; en mode veille, se réveille tout de suite si une page s'ouvre."""
    if not idle():
        time.sleep(active_s)
        return
    _sleepers[0].clear()
    _sleepers[0].wait(idle_s)


def state() -> dict:
    with _lock:
        return {"idle": _viewers == 0 and time.time() - _last_view > IDLE_AFTER, "viewers": _viewers}
