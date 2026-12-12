"""
Auspex — diagnostic : plantages, redémarrages imprévus, processus trop gourmands.

Sources (lecture seule, sans droits administrateur) :
  - rapports de macOS : /Library/Logs/DiagnosticReports et ~/Library/Logs/DiagnosticReports
    (et leurs sous-dossiers « Retired », où macOS range les rapports déjà envoyés) ;
  - `last reboot shutdown` : un démarrage sans arrêt propre juste avant = redémarrage imprévu.
Seule la première ligne (ou l'en-tête) de chaque rapport est lue : jamais le contenu détaillé.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import time
from datetime import datetime
from pathlib import Path

HOME = Path.home()
DIRS = [Path("/Library/Logs/DiagnosticReports"), HOME / "Library/Logs/DiagnosticReports"]

# bug_type des rapports .ips (documentés par Apple dans les en-têtes des rapports)
IPS_KINDS = {
    "210": ("panic", "Panique du noyau : le Mac a redémarré de force"),
    "288": ("panic", "Arrêt d'urgence du système (stackshot)"),
    "309": ("crash", "Plantage d'appli"),
    "109": ("crash", "Plantage d'appli"),
    "298": ("memory", "Mémoire saturée : macOS a fermé des processus"),
    "385": ("hang", "Appli bloquée (ne répondait plus)"),
    "211": ("other", "Rapport d'analyse"),
}
DIAG_EVENTS = {
    "disk writes": ("disk", "Écrit beaucoup sur le SSD"),
    "cpu usage": ("cpu", "A monopolisé le processeur"),
    "wakeups": ("wakeups", "Réveille trop souvent le processeur (batterie)"),
    "hang": ("hang", "Appli bloquée (ne répondait plus)"),
}

_cache: dict = {"ts": 0.0, "data": None}


def _ips(p: Path) -> dict | None:
    try:
        with p.open("r", encoding="utf-8", errors="replace") as f:
            head = json.loads(f.readline())
    except Exception:  # noqa: BLE001
        return None
    bt = str(head.get("bug_type", ""))
    kind, label = IPS_KINDS.get(bt, ("other", "Erreur d'un processus"))
    if p.name.startswith("ExcUserFault"):
        kind, label = "fault", "Erreur interne d'un processus (sans plantage visible)"
    name = head.get("app_name") or head.get("name") or p.name.split("-20")[0].split("_")[-1]
    if p.name.startswith("JetsamEvent"):
        name = "macOS"
    out = {"kind": kind, "label": label, "name": name, "bug_type": bt}
    if bt == "298":   # mémoire saturée : quel processus occupait le plus ?
        try:
            body = json.loads(p.read_text(encoding="utf-8", errors="replace").split("\n", 1)[1])
            out["detail"] = "Le plus gros : " + str(body.get("largestProcess") or "?")
        except Exception:  # noqa: BLE001
            pass
    return out


def _diag(p: Path) -> dict | None:
    try:
        with p.open("r", encoding="utf-8", errors="replace") as f:
            head = f.read(4000)
    except OSError:
        return None
    ev = re.search(r"^Event:\s*(.+)$", head, re.M)
    cmd = re.search(r"^Command:\s*(.+)$", head, re.M)
    if not ev:
        return None
    key = ev.group(1).strip().lower()
    kind, label = next(((k, l) for e, (k, l) in DIAG_EVENTS.items() if e in key), ("other", key))
    out = {"kind": kind, "label": label, "name": (cmd.group(1).strip() if cmd else p.name.split("_")[0])}
    if not cmd:
        return None   # récapitulatifs quotidiens du système, sans processus désigné
    w = re.search(r"^Writes:\s*([\d.]+) MB .*? over (\d+) seconds", head, re.M)
    c = re.search(r"^CPU:\s*(\d+) seconds cpu time over (\d+) seconds \((\d+)% cpu average\)", head, re.M)
    if w:
        out["detail"] = f"{float(w.group(1)) / 1024:.1f} Go écrits en {int(w.group(2)) // 60} min".replace(".", ",")
    elif c:
        out["detail"] = f"{c.group(3)} % de processeur en moyenne pendant {c.group(2)} s"
    return out


def reports(days: int = 30) -> list[dict]:
    limit = time.time() - days * 86400
    out = []
    for d in DIRS:
        for sub in (d, d / "Retired"):
            try:
                entries = list(sub.iterdir())
            except OSError:
                continue
            for p in entries:
                if p.name.startswith(("Analytics", ".")) or p.is_symlink():
                    continue
                try:
                    mt = p.stat().st_mtime
                except OSError:
                    continue
                if mt < limit:
                    continue
                info = None
                if p.suffix == ".ips":
                    info = _ips(p)
                elif p.suffix == ".panic":
                    info = {"kind": "panic", "label": IPS_KINDS["210"][1], "name": "noyau"}
                elif p.suffix == ".diag":
                    info = _diag(p)
                if not info or info["kind"] == "other" and info.get("bug_type") == "211":
                    continue
                m = re.search(r"(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})", p.name)
                ts = datetime.strptime("".join(m.groups()), "%Y-%m-%d%H%M%S").timestamp() if m else mt
                info.update({"ts": ts, "file": str(p), "system": str(p).startswith("/Library")})
                out.append(info)
    out.sort(key=lambda r: -r["ts"])
    return out


def boots() -> list[dict]:
    """Démarrages, avec « imprévu » si aucun arrêt propre ne les précède."""
    try:
        txt = subprocess.run(["/usr/bin/last", "reboot", "shutdown"], capture_output=True, text=True, timeout=10).stdout
    except Exception:  # noqa: BLE001
        return []
    year_m = re.search(r"wtmp begins \w+ \w+ +\d+ [\d:]+ \w+ (\d{4})", txt)
    year = int(year_m.group(1)) if year_m else datetime.now().year
    events = []
    for ln in txt.splitlines():
        m = re.match(r"^(reboot|shutdown)\s+time\s+\w+\s+(\w+)\s+(\d+)\s+(\d+):(\d+)", ln)
        if not m:
            continue
        kind, mon, day, hh, mm = m.groups()
        try:
            dt = datetime.strptime(f"{year} {mon} {day} {hh}:{mm}", "%Y %b %d %H:%M")
        except ValueError:
            continue
        if dt > datetime.now():          # changement d'année dans le journal
            dt = dt.replace(year=dt.year - 1)
        events.append((dt.timestamp(), kind))
    events.reverse()   # `last` liste du plus récent au plus ancien ; on garde son ordre (à la minute près, il départage)
    out = []
    for i, (ts, kind) in enumerate(events):
        if kind != "reboot":
            continue
        clean = i > 0 and events[i - 1][1] == "shutdown"
        first = i == 0
        out.append({"ts": ts, "clean": clean or first, "first_record": first})
    out.reverse()
    return out


def summary(days: int = 30) -> dict:
    if time.time() - _cache["ts"] < 60 and _cache["data"]:
        return _cache["data"]
    reps = reports(days)
    bt = boots()
    limit = time.time() - days * 86400
    unexpected = [b for b in bt if not b["clean"] and b["ts"] >= limit]
    for b in unexpected:   # une panique juste avant ce démarrage ?
        b["panic"] = any(r["kind"] == "panic" and 0 <= b["ts"] - r["ts"] < 1800 for r in reps)
    count = {}
    for r in reps:
        count[r["kind"]] = count.get(r["kind"], 0) + 1
    hogs = {}
    for r in reps:
        if r["kind"] in ("cpu", "disk", "wakeups"):
            h = hogs.setdefault((r["name"], r["kind"]), {"name": r["name"], "kind": r["kind"], "label": r["label"], "count": 0, "last": 0})
            h["count"] += 1
            h["last"] = max(h["last"], r["ts"])
    data = {"days": days, "reports": [{k: v for k, v in r.items() if k != "file"} for r in reps[:150]],
            "count": count, "boots": bt[:30], "unexpected": unexpected,
            "hogs": sorted(hogs.values(), key=lambda h: -h["count"])}
    _cache.update(ts=time.time(), data=data)
    return data


def reveal_report(idx_ts: float) -> bool:
    """Affiche dans le Finder le rapport dont l'horodatage correspond (le navigateur n'envoie pas de chemin)."""
    for r in reports(30):
        if abs(r["ts"] - idx_ts) < 0.5:
            subprocess.run(["/usr/bin/open", "-R", r["file"]], timeout=10)
            return True
    return False


# ------------------------------------------------------------------ veille : qui l'empêche, et ce que coûte la nuit
SYSTEM_SLEEP_KEYS = ("PreventUserIdleSystemSleep", "PreventSystemSleep", "NoIdleSleepAssertion")
DISPLAY_SLEEP_KEYS = ("PreventUserIdleDisplaySleep", "NoDisplaySleepAssertion")


def sleep_blockers() -> list[dict]:
    """Applis qui empêchent la mise en veille en ce moment (pmset -g assertions, sans droits). macOS lui-même est ignoré."""
    try:
        txt = subprocess.run(["/usr/bin/pmset", "-g", "assertions"], capture_output=True, text=True, timeout=10).stdout
    except Exception:  # noqa: BLE001
        return []
    out = []
    for ln in txt.splitlines():
        m = re.match(r'\s*pid (\d+)\((.+?)\): \[[^\]]*\] ([\d:]+) (\w+) named: "(.*?)"', ln)
        if not m:
            continue
        pid, proc, dur, kind, name = m.groups()
        if proc in ("powerd", "WindowServer", "coreaudiod", "hidd") or kind not in SYSTEM_SLEEP_KEYS + DISPLAY_SLEEP_KEYS:
            continue
        out.append({"pid": int(pid), "proc": proc, "since": dur, "what": "écran" if kind in DISPLAY_SLEEP_KEYS else "Mac",
                    "reason": name[:120]})
    return out


_sleep_cache: dict = {"t": 0.0, "v": None}


def sleep_report(days: int = 7) -> dict:
    """Nuits sur batterie : % perdu pendant la veille et réveils en douce (pmset -g log, ~5 s : gardé 30 min)."""
    if _sleep_cache["v"] is not None and time.time() - _sleep_cache["t"] < 1800:
        return _sleep_cache["v"]
    try:
        txt = subprocess.run(["/usr/bin/pmset", "-g", "log"], capture_output=True, text=True, timeout=40).stdout
    except Exception:  # noqa: BLE001
        return {"sessions": [], "dark": 0, "reasons": []}
    t0 = time.time() - days * 86400
    sessions, cur, dark, reasons = [], None, 0, {}
    for ln in txt.splitlines():
        m = re.match(r"^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) [+-]\d{4} (Sleep|Wake|DarkWake)\s+(.*)$", ln)
        if not m:
            continue
        try:
            ts = datetime.strptime(m.group(1), "%Y-%m-%d %H:%M:%S").timestamp()
        except ValueError:
            continue
        if ts < t0:
            continue
        kind, rest = m.group(2), m.group(3)
        if rest.startswith("Requests"):      # « Wake Requests » : une liste de réveils prévus, pas un réveil
            continue
        ch = re.search(r"Using (?:BATT|Batt|AC) \(Charge:\s*(\d+)%\)", rest)
        on_batt = "Using BATT" in rest or "Using Batt" in rest
        pct = int(ch.group(1)) if ch else None
        if kind == "Sleep" and "Maintenance Sleep" not in rest:
            cur = {"start": ts, "pct": pct, "batt": on_batt, "dark": 0}
        elif kind == "DarkWake":
            dark += 1
            if cur:
                cur["dark"] += 1
            r = re.search(r"due to (.+?)(?: Using|$)", rest)
            if r:
                key = re.sub(r"\(0x[0-9a-f]+\)|/", " ", r.group(1)).split()[0][:40]
                reasons[key] = reasons.get(key, 0) + 1
        elif kind == "Wake" and cur:
            hours = (ts - cur["start"]) / 3600
            if cur["batt"] and on_batt and cur["pct"] is not None and pct is not None and hours >= 1:
                sessions.append({"start": cur["start"], "hours": round(hours, 1), "lost": cur["pct"] - pct, "dark": cur["dark"]})
            cur = None
    top = sorted(reasons.items(), key=lambda x: -x[1])[:4]
    res = {"sessions": sessions[-10:], "dark": dark, "reasons": [{"name": k, "count": v} for k, v in top], "days": days}
    _sleep_cache.update(t=time.time(), v=res)
    return res
