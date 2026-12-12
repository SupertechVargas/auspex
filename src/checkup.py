"""
Auspex — bilan en un clic et note de santé.

Le bilan ne modifie rien : il lit l'état du Mac, lance l'analyse du stockage et la vérification
du SSD (lecture seule, diskutil verifyVolume), puis note chaque point.
Barème (100 points) : stockage 25, SSD 15, batterie 15, mémoire 15, températures 10,
stabilité 10, réseau 5, entretien 5. Chaque point perdu est expliqué avec ce qu'il faut faire.
"""
from __future__ import annotations

import json
import threading
import time
from pathlib import Path

import actions
import diag

TRASHABLE_CATS = ("caches", "logs", "installers", "dev")


def _gb(v):
    return None if v is None else v / 1e9


class Checkup:
    def __init__(self, ctx: dict, store: Path | None = None):
        self.ctx = ctx
        self.store = store   # dernier bilan gardé sur disque : il survit à un redémarrage d'Auspex
        self.lock = threading.Lock()
        last = None
        if store and store.exists():
            try:
                last = json.loads(store.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                last = None
        self.state = {"running": False, "step": "", "progress": 0.0, "result": last}

    def status(self) -> dict:
        with self.lock:
            return dict(self.state)

    def start(self) -> bool:
        with self.lock:
            if self.state["running"]:
                return False
            self.state.update(running=True, step="Démarrage", progress=0.0)
        threading.Thread(target=self._run, daemon=True).start()
        return True

    def _step(self, step, p):
        with self.lock:
            self.state.update(step=step, progress=p)

    def _run(self):
        try:
            res = self._collect()
        except Exception as e:  # noqa: BLE001
            res = {"error": str(e)}
        with self.lock:
            self.state.update(running=False, step="Terminé", progress=1.0, result=res)
        if self.store and "score" in res:
            try:
                self.store.write_text(json.dumps(res, ensure_ascii=False), encoding="utf-8")
            except OSError:
                pass
        hist = self.ctx.get("history")
        if hist and "score" in res:
            hist.log_action("Bilan", f"Note {res['score']}/100 ({res['grade']})", True)

    def _collect(self) -> dict:
        ctx, cfg = self.ctx, self.ctx["cfg"]
        th = cfg.get("thresholds", {})
        snap = ctx["latest"]() or {}
        hist = ctx.get("history")
        checks = []

        def add(area, title, status, value, advice, lost):
            checks.append({"area": area, "title": title, "status": status, "value": value,
                           "advice": advice, "lost": lost})

        # 1. Stockage : espace libre + ce qui se récupère sans risque
        self._step("Analyse du stockage", 0.05)
        sc: actions.Scanner = ctx["scanner"]
        sc.start()
        t = time.time()
        while sc.status()["running"] and time.time() - t < 120:
            time.sleep(0.5)
            self._step("Analyse du stockage", 0.05 + 0.4 * sc.status()["progress"])
        cats = ((sc.status().get("result") or {}).get("categories")) or []
        recover = sum(i["size"] for c in cats if c["key"] in TRASHABLE_CATS for i in c["items"] if i.get("trashable"))
        d = snap.get("disk") or {}
        free, total = d.get("free"), d.get("total")
        pct = 100 * free / total if free and total else None
        lost = 0
        status = "ok"
        if pct is not None and (pct < 10 or free < th.get("disk_free_gb_min", 30) * 1e9 * 0.66):
            status, lost = "bad", 20
        elif pct is not None and (pct < 15 or free < th.get("disk_free_gb_min", 30) * 1e9):
            status, lost = "warn", 10
        adv = "Rien à faire."
        if recover > 1e9:
            adv = f"{recover / 1e9:.1f} Go récupérables sans risque (caches, journaux, installateurs) : page Stockage.".replace(".", ",", 1)
            lost += 5 if status == "ok" else 0
            status = status if status != "ok" else "warn"
        add("Stockage", "Espace libre", status,
            None if pct is None else f"{free / 1e9:.0f} Go libres ({pct:.0f} %)", adv, min(25, lost))

        # 2. SSD : vérification du système de fichiers (lecture seule)
        self._step("Vérification du SSD (environ 15 s)", 0.5)
        v = actions._verify_disk()
        add("SSD", "Système de fichiers", "ok" if v["ok"] else "bad", "Sain" if v["ok"] else "Problème signalé",
            "Rien à faire." if v["ok"] else "Lance S.O.S. dans Utilitaire de disque, et sauvegarde tes données.",
            0 if v["ok"] else 15)
        sm = d.get("smart")
        if sm and sm.get("wear_pct") is not None:
            w = sm["wear_pct"]
            st_ = "bad" if w >= th.get("ssd_wear_pct", [70, 90])[1] else "warn" if w >= th.get("ssd_wear_pct", [70, 90])[0] else "ok"
            add("SSD", "Usure", st_, f"{w} %", "Rien à faire." if st_ == "ok" else "Prévois une sauvegarde régulière.",
                0 if st_ == "ok" else 5)

        # 3. Batterie
        self._step("Batterie et mémoire", 0.75)
        b = ((snap.get("hw") or {}).get("battery")) or {}
        h = b.get("health_pct")
        if h is not None:
            st_ = "ok" if h >= 90 else "warn" if h >= 80 else "bad"
            add("Batterie", "Capacité restante", st_,
                f"{h:.1f} % de l'origine · {b.get('cycles')} cycles sur {b.get('cycles_design') or '?'} prévus".replace(".", ",", 1),
                "Rien à faire." if st_ == "ok" else
                "Usure normale, à surveiller." if st_ == "warn" else "Sous 80 % : Apple recommande le remplacement.",
                {"ok": 0, "warn": 5, "bad": 12}[st_])

        # 4. Mémoire (sur 7 jours d'historique)
        ts7 = hist.temp_stats(7) if hist else {}
        reps = diag.summary(30)
        jets = reps["count"].get("memory", 0)
        swap = ts7.get("swap_max_gb") or ((snap.get("mem") or {}).get("swap_used") or 0) / 1024 ** 3
        sw = th.get("swap_gb", [2, 6])
        st_ = "bad" if swap >= sw[1] else "warn" if swap >= sw[0] or jets >= 3 else "ok"
        add("Mémoire", "Saturation de la mémoire", st_,
            f"swap max {swap:.1f} Go · {jets} saturation(s) en 30 j".replace(".", ",", 1),
            "Rien à faire." if st_ == "ok" else
            "Ferme les applis gourmandes (onglets, IA, jeux) : page Mémoire et applis. Avec 8 Go, c'est la limite principale de ce Mac.",
            {"ok": 0, "warn": 6, "bad": 12}[st_])

        # 5. Températures
        tmax = ts7.get("cpu_t_max") or (snap.get("temp") or {}).get("cpu")
        ct = th.get("cpu_temp", [90, 100])
        if tmax is not None:
            st_ = "bad" if tmax >= ct[1] else "warn" if tmax >= ct[0] else "ok"
            mins = ts7.get("minutes") or 0
            span = "maintenant (pas encore d'historique)" if mins < 60 else \
                f"maximum sur {mins // 60} h" if mins < 2880 else f"maximum sur {min(7, mins // 1440)} j"
            add("Températures", "Processeur", st_, f"{tmax:.0f} °C, {span}",
                "Rien à faire." if st_ == "ok" else "Dégage les aérations, évite de l'utiliser sur un lit ou un canapé.",
                {"ok": 0, "warn": 4, "bad": 10}[st_])

        # 6. Stabilité
        self._step("Journaux de plantage", 0.85)
        unexp = reps["unexpected"]
        panics = reps["count"].get("panic", 0)
        crashes = reps["count"].get("crash", 0)
        st_ = "bad" if panics else "warn" if unexp or crashes >= 5 else "ok"
        add("Stabilité", "Plantages et redémarrages (30 j)", st_,
            f"{len(unexp)} redémarrage(s) imprévu(s) · {panics} panique(s) · {crashes} plantage(s) d'appli",
            "Rien à faire." if st_ == "ok" else "Détails et causes : page Diagnostic.",
            {"ok": 0, "warn": 4, "bad": 10}[st_])

        # 7. Réseau
        outs = hist.outages(7) if hist else []
        st_ = "warn" if len(outs) >= 3 else "ok"
        add("Réseau", "Coupures (7 j)", st_, f"{len(outs)} coupure(s)",
            "Rien à faire." if st_ == "ok" else "Liste horodatée : page Diagnostic (utile pour ton fournisseur).",
            0 if st_ == "ok" else 3)

        # 8. Entretien
        up = snap.get("uptime") or 0
        items = actions.startup_items()
        st_ = "warn" if up > 14 * 86400 else "ok"
        add("Entretien", "Redémarrage et démarrage auto", st_,
            f"allumé depuis {up / 86400:.0f} j · {len(items)} programme(s) tiers au démarrage",
            "Rien à faire." if st_ == "ok" else "Redémarre le Mac de temps en temps : ça libère la mémoire et applique les mises à jour.",
            0 if st_ == "ok" else 2)

        score = max(0, 100 - sum(c["lost"] for c in checks))
        grade = "Très bon" if score >= 85 else "Bon" if score >= 70 else "À surveiller" if score >= 50 else "À traiter"
        return {"ts": time.time(), "score": score, "grade": grade, "checks": checks,
                "history_minutes": ts7.get("minutes") or 0, "recoverable": recover}
