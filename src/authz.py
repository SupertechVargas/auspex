"""
Auspex — autorisation des actions sensibles, côté serveur.

Le jeton d'accès protège la lecture et les actions anodines. Pour tout ce qui modifie le Mac, l'app signe
chaque demande (après Touch ID) avec une clé qu'elle transmet au serveur par son entrée standard : la clé
n'apparaît ni dans la ligne de commande, ni dans l'environnement, ni sur le disque.
Lancé sans l'app (Terminal), il n'y a pas de Touch ID possible : seul le jeton est exigé.
"""
from __future__ import annotations

import hashlib
import hmac
import threading
import time

# Même liste que SENSITIVE dans web/app.js (vérifié par les tests).
SENSITIVE = frozenset((
    "/api/trash", "/api/empty-trash", "/api/quit-app", "/api/uninstall", "/api/tool", "/api/purge", "/api/boost", "/api/lowpower", "/api/settings", "/api/startup/toggle", "/api/tabs/close", "/api/history/export", "/api/shutdown", "/api/leftovers/trash", "/api/restart", "/api/icloud/evict",
))
MAX_AGE = 120   # secondes : le temps de l'envoi, pas plus


class Guard:
    def __init__(self, key: str):
        self.key = key.encode()
        self.seen: dict[str, float] = {}
        self.lock = threading.Lock()

    def allow(self, path: str, body: bytes, header: str) -> bool:
        try:
            ts, nonce, mac = header.split(".")
            age = time.time() - int(ts)
        except ValueError:
            return False
        msg = "\n".join([ts, nonce, path, hashlib.sha256(body).hexdigest()]).encode()
        want = hmac.new(self.key, msg, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(want.encode(), mac.encode("utf-8", "replace")) or not -5 <= age <= MAX_AGE:
            return False
        with self.lock:
            now = time.time()
            self.seen = {n: t for n, t in self.seen.items() if now - t < MAX_AGE + 10}
            if nonce in self.seen:
                return False
            self.seen[nonce] = now
        return True
