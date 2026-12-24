"""
Auspex — réglages modifiables depuis l'interface.

Fichier : ~/Library/Application Support/Auspex/settings.json (hors du code et de l'app signée).
Chaque valeur est contrôlée ici : liste de choix ou bornes. Une valeur inconnue est ignorée,
jamais écrite telle quelle. L'apparence est gardée par la page (stockage local du navigateur),
Touch ID / notifications / ouverture de session par l'app.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

PATH = Path.home() / "Library" / "Application Support" / "Auspex" / "settings.json"

CHOICES = {
    "interval_ms": [500, 1000, 2000, 5000],
    "history_days": [7, 30, 90],
    "log_days": [0, 7, 14, 30],
    "internet_host": ["1.1.1.1", "8.8.8.8", "9.9.9.9"],
    "auto_checkup_days": [0, 7, 14, 30],
    "auto_clean_days": [0, 7, 14, 30],
    "dupes_min_kb": [100, 1024, 10240, 102400],      # taille minimale d'un doublon (100 Ko, 1 Mo, 10 Mo, 100 Mo)
    "auto_dupes_days": [0, 1, 7],                    # analyse des doublons en fond
}
# seuils : [attention, critique] (ou une seule valeur) avec bornes
THRESHOLDS = {
    "cpu_temp": (60, 110), "gpu_temp": (60, 110), "ssd_temp": (40, 90),
    "disk_used_pct": (50, 99), "swap_gb": (0.5, 16), "inet_ms": (20, 2000),
    "net_loss_pct": (1, 100),
}
DEFAULTS = {"interval_ms": 1000, "history_days": 30, "log_days": 14, "internet_host": "1.1.1.1",
            "auto_checkup_days": 7, "auto_clean_days": 0, "dupes_min_kb": 1024, "auto_dupes_days": 1}


def migrate():
    """Passage de SysMon à Auspex : reprend l'ancien dossier de réglages s'il existe."""
    old = PATH.parent.parent / "SysMon"
    if old.is_dir() and not PATH.parent.exists():
        try:
            old.rename(PATH.parent)
        except OSError:
            pass


def load() -> dict:
    try:
        raw = json.loads(PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return clean(raw)


def clean(raw: dict) -> dict:
    out: dict = {}
    if not isinstance(raw, dict):
        return out
    for k, allowed in CHOICES.items():
        v = raw.get(k)
        if not isinstance(v, bool) and v in allowed:
            out[k] = v
    if isinstance(raw.get("swap_manual"), bool):
        out["swap_manual"] = raw["swap_manual"]      # vrai = seuils de swap choisis à la main, faux = automatiques
    th = raw.get("thresholds")
    if isinstance(th, dict):
        good = {}
        for k, (lo, hi) in THRESHOLDS.items():
            v = th.get(k)
            if (isinstance(v, list) and len(v) == 2 and all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in v)
                    and lo <= v[0] < v[1] <= hi):
                good[k] = [round(float(v[0]), 1), round(float(v[1]), 1)]
        if good:
            out["thresholds"] = good
    return out


def save(new: dict) -> dict:
    cur = load()
    c = clean(new)
    if c.get("swap_manual") is False:
        # retour à l'automatique : le seuil de swap enregistré (même celui que l'écran renvoie tel quel) disparaît
        c.get("thresholds", {}).pop("swap_gb", None)
        cur.get("thresholds", {}).pop("swap_gb", None)
    if "thresholds" in c:
        cur.setdefault("thresholds", {}).update(c.pop("thresholds"))
    cur.update(c)
    PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(cur, indent=2, ensure_ascii=False), encoding="utf-8")
    os.chmod(tmp, 0o600)
    tmp.replace(PATH)
    return cur


def reset():
    try:
        PATH.unlink()
    except FileNotFoundError:
        pass


def apply(cfg: dict):
    """Fusionne les réglages de l'utilisateur dans la configuration chargée au démarrage."""
    s = load()
    for k in ("interval_ms", "log_days", "internet_host"):
        if k in s:
            cfg[k] = s[k]
    cfg["history_days"] = s.get("history_days", DEFAULTS["history_days"])
    cfg["auto_checkup_days"] = s.get("auto_checkup_days", DEFAULTS["auto_checkup_days"])
    cfg["auto_clean_days"] = s.get("auto_clean_days", DEFAULTS["auto_clean_days"])
    cfg["dupes_min_kb"] = s.get("dupes_min_kb", DEFAULTS["dupes_min_kb"])
    cfg["auto_dupes_days"] = s.get("auto_dupes_days", DEFAULTS["auto_dupes_days"])
    cfg["swap_manual"] = s.get("swap_manual", False)
    cfg["thresholds"].update(s.get("thresholds", {}))
