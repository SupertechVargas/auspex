"""
Auspex — bilan en un clic et note de santé.

Le bilan ne modifie rien : il lit l'état du Mac, lance l'analyse du stockage et la vérification
du SSD (lecture seule, diskutil verifyVolume), puis note chaque point.
Barème (100 points) : stockage 25, SSD 15, batterie 15, mémoire 15, températures 10,
stabilité 10, réseau 5, entretien 5. Chaque point perdu est expliqué avec ce qu'il faut faire.
"""
from __future__ import annotations

import json
import re
import subprocess
import threading
import time
from pathlib import Path

import actions
import diag

TRASHABLE_CATS = ("caches", "logs", "installers", "dev")


# Bouton « Corriger » de chaque alerte : vraie correction quand elle existe, sinon la bonne page.
FIXES = {
    "Espace libre": {"kind": "clean", "label": "Nettoyer"},
    "Protections de macOS": {"kind": "tool", "id": "firewall", "label": "Activer le coupe-feu"},
    "Saturation de la mémoire": {"kind": "go", "id": "memory", "label": "Voir les applis"},
    "Plantages et redémarrages (30 j)": {"kind": "go", "id": "diag", "label": "Voir les causes"},
    "Coupures (7 j)": {"kind": "go", "id": "diag", "label": "Voir les coupures"},
    "Time Machine": {"kind": "open", "id": "timemachine", "label": "Ouvrir Time Machine"},
    "Mises à jour de macOS": {"kind": "open", "id": "update", "label": "Installer"},
}


def swap_limits(pair: list, ram: int | None, manual: bool | None = None) -> list:
    """Sur un Mac de 8 Go, macOS utilise le swap en temps normal : les seuils d'origine y sont doublés.
    Un seuil choisi dans les Réglages est respecté tel quel, y compris 2/6 (manual=True).
    Sans choix (manual faux ou inconnu), 2/6 enregistré par un ancien réglage vaut « automatique »."""
    if manual:
        return list(pair)
    return [4, 8] if list(pair) == [2, 6] and ram and ram <= 8.5 * 1024 ** 3 else list(pair)


def backup_age_days(last: str | None, now: float | None = None) -> int | None:
    """Âge en jours d'une date « AAAA-MM-JJ HH:MM » ; None si on ne la connaît pas."""
    try:
        t = time.mktime(time.strptime(last or "", "%Y-%m-%d %H:%M"))
    except ValueError:
        return None
    return int(((now or time.time()) - t) // 86400)


def fix_for(title: str) -> dict | None:
    return FIXES.get(title)


def boot_time() -> float:
    m = re.search(r"sec = (\d+)", _out(["/usr/sbin/sysctl", "-n", "kern.boottime"], 5))
    return float(m.group(1)) if m else 0.0


def is_stale(ts: float | None, boot: float, now: float) -> bool:
    """Bilan à refaire : absent, de plus d'un jour, ou antérieur au dernier démarrage du Mac."""
    return ts is None or now - ts > 86400 or ts < boot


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
            st = dict(self.state)
        res = st.get("result") or {}
        st["stale"] = not st["running"] and is_stale(res.get("ts"), boot_time(), time.time())
        return st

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
                           "advice": advice, "lost": lost, "fix": None if status == "ok" else fix_for(title)})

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
        if recover > 5e9:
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
        h = b.get("apple_pct") or b.get("health_pct")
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
        sw = swap_limits(th.get("swap_gb", [2, 6]), (snap.get("mem") or {}).get("total"), cfg.get("swap_manual"))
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

        # 9. Sécurité : protections de macOS (lecture seule, sans droits administrateur)
        self._step("Protections de macOS", 0.9)
        sec = security_state()
        weak = [k for k in ("filevault", "sip", "gatekeeper") if sec.get(k) is False]
        st_ = "bad" if weak else "warn" if sec.get("firewall") is False else "ok"
        names = {"filevault": "chiffrement FileVault", "sip": "protection du système (SIP)", "gatekeeper": "Gatekeeper"}
        val = " · ".join(f"{lab} {'oui' if sec.get(k) else 'non' if sec.get(k) is False else '?'}" for k, lab in
                         (("filevault", "FileVault"), ("firewall", "coupe-feu"), ("sip", "SIP"), ("gatekeeper", "Gatekeeper")))
        adv = ("Rien à faire." if st_ == "ok" else
               "Le coupe-feu est coupé (réglage d'origine d'Apple). Le bouton l'active ; macOS demande ton mot de passe une fois."
               if st_ == "warn" else "À réactiver : " + ", ".join(names[k] for k in weak) + ".")
        add("Sécurité", "Protections de macOS", st_, val, adv, {"ok": 0, "warn": 1, "bad": 8}[st_])

        # 10. Mises à jour de macOS (demande la liste à Apple, ~10 s)
        self._step("Mises à jour de macOS (environ 10 s)", 0.93)
        up_ = software_updates()
        if up_ is None:
            add("Entretien", "Mises à jour de macOS", "ok", "non vérifié (pas de réponse d'Apple)", "Réessaie plus tard.", 0)
        else:
            st_ = "warn" if up_ else "ok"
            add("Entretien", "Mises à jour de macOS", st_, "à jour" if not up_ else f"{len(up_)} en attente : " + ", ".join(up_[:3]),
                "Rien à faire." if not up_ else "Installe-les : Réglages Système → Général → Mise à jour de logiciels.",
                0 if not up_ else 3)

        # 11. Sauvegarde Time Machine
        tm = time_machine()
        old = backup_age_days(tm.get("last")) if tm.get("configured") else None
        st_ = "ok" if tm.get("configured") and (old is None or old <= 30) else "warn"
        add("Sauvegarde", "Time Machine", st_,
            ("configurée" + (f", dernière : {tm['last']}" if tm.get("last") else "")) if tm.get("configured") else "aucune sauvegarde configurée",
            "Rien à faire." if st_ == "ok" else
            f"Dernière sauvegarde il y a {old} jours : rebranche le disque de sauvegarde." if old else
            "Sans sauvegarde, une panne du SSD fait tout perdre. Branche un disque externe et active Time Machine : Réglages Système → Général → Time Machine.",
            0 if st_ == "ok" else 5)

        score = max(0, 100 - sum(c["lost"] for c in checks))
        grade = "Très bon" if score >= 85 else "Bon" if score >= 70 else "À surveiller" if score >= 50 else "À traiter"
        return {"ts": time.time(), "score": score, "grade": grade, "checks": checks,
                "history_minutes": ts7.get("minutes") or 0, "recoverable": recover}


def _out(cmd: list[str], timeout: float = 10) -> str:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return (r.stdout + r.stderr).strip()
    except Exception:  # noqa: BLE001
        return ""


def security_state() -> dict:
    """Protections de macOS, lues sans droits administrateur. None = lecture impossible."""
    def yn(txt, on, off):
        t = txt.lower()
        return True if on in t else False if off in t else None
    return {
        "filevault": yn(_out(["/usr/bin/fdesetup", "status"]), "is on", "is off"),
        "firewall": yn(_out(["/usr/libexec/ApplicationFirewall/socketfilterfw", "--getglobalstate"]), "enabled", "disabled"),
        "sip": yn(_out(["/usr/bin/csrutil", "status"]), "enabled", "disabled"),
        "gatekeeper": yn(_out(["/usr/sbin/spctl", "--status"]), "assessments enabled", "assessments disabled"),
    }


def software_updates() -> list[str] | None:
    """Noms des mises à jour proposées par Apple ([] = à jour, None = pas de réponse)."""
    out = _out(["/usr/sbin/softwareupdate", "-l"], timeout=60)
    if "No new software available" in out:
        return []
    names = [ln.split("Label:", 1)[1].strip() for ln in out.splitlines() if "Label:" in ln]
    return names or None


def time_machine() -> dict:
    out = _out(["/usr/bin/tmutil", "destinationinfo"])
    if not out or "No destinations configured" in out:
        return {"configured": False}
    last = _out(["/usr/bin/tmutil", "latestbackup"])
    m = re.search(r"(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})", last)
    return {"configured": True, "last": f"{m.group(1)} {m.group(2)}:{m.group(3)}" if m else None}
