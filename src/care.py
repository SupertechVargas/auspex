"""
Auspex — entretien de fond, fait comme un pro : peu de bruit, des chiffres vrais, des actions réversibles.

  FolderWatch   : mesure une fois par jour les dossiers qui comptent et repère ceux qui grossissent
                  anormalement (plus de 1 Go en une semaine).
  safe_clean()  : ce qu'on peut enlever sans aucun risque (caches d'applis fermées, journaux, caches de
                  téléchargement, installateurs déjà utilisés). Tout part à la Corbeille.
  system_space(): ce que macOS occupe lui-même, expliqué (dossier de démarrage, secours, mémoire virtuelle, modèles).
  ram_waste()   : ce qui prend de la mémoire pour rien : applis qui grossissent, programmes de fond, besoin de redémarrer.
  self_cost()   : ce que coûte Auspex lui-même (mémoire, processeur), comparé à son budget.
"""
from __future__ import annotations

import json
import os
import plistlib
import re
import subprocess
import threading
import time
from datetime import date, timedelta
from pathlib import Path

import actions

HOME = Path.home()
GB = 1024 ** 3
GROW_ALERT = 1 * GB            # alerte : plus de 1 Go gagné en 7 jours
MIN_TRACK = 50 * 1024 ** 2     # on ne garde que les dossiers d'au moins 50 Mo
KEEP_DAYS = 35

# Budget d'Auspex (moteur + capteurs), fenêtre fermée. Vérifié par tests/budget.py.
BUDGET = {"rss_mb": 60, "cpu_pct_idle": 1.5}

# Noms lisibles des dossiers suivis
LABELS = {"Library/Caches": "Caches", "Library/Application Support": "Données des applis", "Library/Logs": "Journaux",
          "Library/Developer": "Outils de développement", "Downloads": "Téléchargements", ".cache": "Caches (outils)",
          ".local/share": "Outils installés", ".npm": "npm", "Library/Containers": "Conteneurs d'applis"}


def _parents() -> list[tuple[Path, bool]]:
    """(dossier, mesurer aussi ses sous-dossiers ?)"""
    out = [(HOME / "Library/Caches", True), (HOME / "Library/Application Support", True), (HOME / "Library/Logs", True),
           (HOME / "Library/Developer", True), (HOME / "Downloads", False), (HOME / ".cache", True),
           (HOME / ".local/share", True), (HOME / ".npm", False),
           (Path("/System/Volumes/Data/System/Library/AssetsV2"), False),
           (Path("/private/var/db/diagnostics"), False)]
    tmp = os.environ.get("TMPDIR")
    if tmp:
        out.append((Path(os.path.realpath(tmp)).parent, False))      # fichiers temporaires de ton compte (vidés au redémarrage)
    return out


def _label(p: Path) -> str:
    s = str(p)
    if s.startswith("/System/Volumes/Data/System/Library/AssetsV2"):
        return "Modèles de macOS (Siri, dictée, Apple Intelligence)"
    if s.startswith("/private/var/db/diagnostics"):
        return "Journaux système de macOS"
    if s.startswith(("/private/var/folders", "/var/folders")):
        return "Fichiers temporaires (vidés au redémarrage)"
    rel = str(p.relative_to(HOME)) if HOME in p.parents or p == HOME else s
    for k, v in LABELS.items():
        if rel == k:
            return v
        if rel.startswith(k + "/"):
            return f"{v} › {rel[len(k) + 1:]}"
    return rel


class FolderWatch:
    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        self.data: dict[str, dict[str, int]] = {}
        self.running = False
        try:
            self.data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass

    def _save(self):
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data), encoding="utf-8")
        os.replace(tmp, self.path)

    def measure(self):
        """Une mesure (≈ 10 à 60 s de lecture disque, une fois par jour)."""
        with self.lock:
            if self.running:
                return
            self.running = True
        try:
            sizes: dict[str, int] = {}
            deadline = time.time() + 300
            for parent, deep in _parents():
                if time.time() > deadline:
                    break
                if not parent.is_dir() or parent.is_symlink():
                    continue
                total = 0
                kids = []
                if deep:
                    try:
                        kids = [k for k in parent.iterdir() if k.is_dir() and not k.is_symlink()]
                    except OSError:
                        kids = []
                if kids:
                    for k in kids:
                        s = actions.tree_size(k, time.time() + 60)
                        total += s
                        if s >= MIN_TRACK:
                            sizes[str(k)] = s
                        time.sleep(0.01)      # laisse respirer le disque
                else:
                    total = actions.tree_size(parent, time.time() + 90)
                if total >= MIN_TRACK:
                    sizes[str(parent)] = total
            today = date.today().isoformat()
            with self.lock:
                self.data[today] = sizes
                limit = (date.today() - timedelta(days=KEEP_DAYS)).isoformat()
                self.data = {d: v for d, v in self.data.items() if d >= limit}
                self._save()
        finally:
            with self.lock:
                self.running = False

    def due(self) -> bool:
        return date.today().isoformat() not in self.data

    def report(self) -> dict:
        with self.lock:
            days = sorted(self.data)
            if not days:
                return {"days": 0, "items": [], "running": self.running}
            today = days[-1]
            # référence : la mesure la plus ancienne des 8 derniers jours (sinon la plus ancienne qu'on ait)
            ref_day = next((d for d in days if d >= (date.fromisoformat(today) - timedelta(days=8)).isoformat()), days[0])
            cur, ref = self.data[today], self.data.get(ref_day, {})
            running = self.running
        span = max(1, (date.fromisoformat(today) - date.fromisoformat(ref_day)).days)
        items = []
        for p, s in cur.items():
            parent_listed = any(p != q and p.startswith(q + "/") for q in cur)   # sous-dossier : on garde les deux
            before = ref.get(p)
            grow = None if before is None or ref_day == today else s - before
            items.append({"path": p.replace(str(HOME), "~", 1), "label": _label(Path(p)), "size": s, "grow": grow,
                          "per_week": None if grow is None else round(grow * 7 / span), "sub": parent_listed,
                          "cache": "/Caches/" in p + "/" or p.endswith("/.cache") or "/.cache/" in p or "/.npm" in p})
        items.sort(key=lambda x: -(x["per_week"] or 0) if x["per_week"] else -x["size"] / 1e15)
        alerts = [i for i in items if (i["per_week"] or 0) >= GROW_ALERT and i["sub"]] or \
                 [i for i in items if (i["per_week"] or 0) >= GROW_ALERT]
        return {"days": len(days), "since": ref_day, "today": today, "span_days": span if ref_day != today else 0,
                "items": items, "alerts": alerts[:5], "running": running}


# ---------------------------------------------------------------- nettoyage sans risque
_clean_lock = threading.Lock()
_clean_items: dict[str, Path] = {}
KEEP_LOGS = actions.KEEP_LOGS
DEV_SAFE = {".cache/uv", ".cache/pip", "Library/Caches/pip", ".npm/_cacache", "Library/Caches/Yarn",
            "Library/Developer/Xcode/DerivedData", "Library/Developer/CoreSimulator/Caches", ".gradle/caches",
            ".cargo/registry/cache", "Library/Developer/Xcode/iOS DeviceSupport",
            "Library/iTunes/iPhone Software Updates"}          # pas les modèles d'IA : longs à retélécharger
INSTALLER_AGE_DAYS = 7


def safe_clean_preview() -> dict:
    running = set()
    for a in actions.list_gui_apps():
        if a.get("id"):
            running.add(a["id"].lower())
        if a.get("bundle"):
            running.add(Path(a["bundle"]).stem.lower())
    groups = {"caches": [], "logs": [], "dev": [], "installers": []}
    now = time.time()

    def add(kind, p: Path, name: str, note: str = ""):
        if not actions.safe_target(p):
            return
        s = actions.tree_size(p, time.time() + 20)
        if s >= 1024 * 1024:
            groups[kind].append({"path": p, "name": name, "size": s, "note": note})

    try:
        for p in sorted((HOME / "Library/Caches").iterdir()):
            low = p.name.lower()
            if p.is_symlink() or low.startswith("com.apple.") or low in running or "auspex" in low:
                continue
            if any(low.startswith(r + ".") or r.startswith(low + ".") for r in running):
                continue
            add("caches", p, p.name)
    except OSError:
        pass
    try:
        for p in sorted((HOME / "Library/Logs").iterdir()):
            if not p.is_symlink() and p.name not in KEEP_LOGS:
                add("logs", p, p.name)
    except OSError:
        pass
    for rel in sorted(DEV_SAFE):
        p = HOME / rel
        if p.exists() and not p.is_symlink():
            add("dev", p, rel)
    try:
        for p in sorted((HOME / "Downloads").iterdir()):
            if p.suffix.lower() in actions.INSTALLER_EXT and not p.is_symlink() and now - p.lstat().st_mtime > INSTALLER_AGE_DAYS * 86400:
                add("installers", p, p.name, "installateur déjà utilisé")
    except OSError:
        pass
    out, n = {}, 0
    with _clean_lock:
        _clean_items.clear()
        for k, lst in groups.items():
            out[k] = []
            for it in sorted(lst, key=lambda x: -x["size"]):
                n += 1
                iid = f"c{n}"
                _clean_items[iid] = it["path"]
                out[k].append({"id": iid, "name": it["name"], "size": it["size"], "note": it["note"],
                               "path": str(it["path"]).replace(str(HOME), "~", 1)})
    total = sum(i["size"] for lst in out.values() for i in lst)
    return {"groups": out, "total": total, "count": n}


def safe_clean_run(ids: list[str] | None = None) -> dict:
    """Met à la Corbeille les éléments choisis (tous si ids est None) de la dernière prévisualisation."""
    with _clean_lock:
        chosen = [(i, p) for i, p in _clean_items.items() if ids is None or i in ids]
    chosen = [(i, p) for i, p in chosen if actions.safe_target(p)]
    sizes = {i: actions.tree_size(p, time.time() + 10) for i, p in chosen}
    flags = actions.trash_paths([p for _, p in chosen])
    done = [i for (i, _), f in zip(chosen, flags) if f]
    with _clean_lock:
        for i in done:
            _clean_items.pop(i, None)
    freed = sum(sizes[i] for i in done)
    return {"ok": bool(done), "done": done, "freed": freed, "failed": len(chosen) - len(done),
            "msg": f"{len(done)} élément(s) à la Corbeille, {freed / GB:.2f} Go"}


# ---------------------------------------------------------------- place prise par macOS
PREBOOT_NORMAL = 15 * GB


def system_space(watch: FolderWatch | None) -> dict:
    vols = []
    try:
        pl = plistlib.loads(subprocess.run(["/usr/sbin/diskutil", "apfs", "list", "-plist"], capture_output=True, timeout=15).stdout)
        for c in pl.get("Containers", []):
            if not any(v.get("Roles") and "Data" in v["Roles"] for v in c.get("Volumes", [])):
                continue
            for v in c.get("Volumes", []):
                role = (v.get("Roles") or ["—"])[0]
                vols.append({"role": role, "name": v.get("Name"), "size": v.get("CapacityInUse", 0)})
            total, free = c.get("CapacityCeiling"), c.get("CapacityFree")
            break
        else:
            total = free = None
    except Exception:  # noqa: BLE001
        total = free = None
    EXPLAIN = {"System": ("macOS lui-même", "Verrouillé et identique sur tous les Mac : rien à faire."),
               "Preboot": ("Fichiers de démarrage et de mise à jour", ""),
               "Recovery": ("Système de secours", "Sert à réparer ou réinstaller macOS : à garder."),
               "Update": ("Mise à jour de macOS", "Espace de travail des mises à jour."),
               "VM": ("Mémoire virtuelle (swap)", "Grandit quand la mémoire manque, se vide au redémarrage."),
               "Data": ("Tes données et tes applis", "Le seul volume que tu remplis toi-même.")}
    for v in vols:
        t, note = EXPLAIN.get(v["role"], (v["name"], ""))
        v["title"] = t
        if v["role"] == "Preboot":
            v["abnormal"] = v["size"] > PREBOOT_NORMAL
            v["note"] = ("Plus gros que la normale (10 à 15 Go) : il contient les composants de macOS et de Rosetta, "
                         "et parfois ceux d'une mise à jour. Il ne faut pas y toucher à la main : macOS le gère seul. "
                         "Installer les mises à jour en attente aide souvent ; sinon, une réinstallation de macOS "
                         "(après sauvegarde) le remet à sa taille normale.") if v["abnormal"] \
                else "Taille normale."
        else:
            v["note"] = note
    inside = []
    if watch:
        rep = watch.report()
        for i in rep["items"]:
            if i["path"].startswith(("/System/Volumes/Data/System", "/private/var", "/var/")):
                inside.append({"label": i["label"], "size": i["size"],
                               "note": "Géré par macOS, retéléchargé au besoin." if "AssetsV2" in i["path"] else
                               "Vidés au redémarrage." if "/var/folders" in i["path"] else "Gérés et nettoyés par macOS."})
    return {"total": total, "free": free, "volumes": vols, "inside_data": inside, "media": media_space(vols)}


MEDIA = {"photos": HOME / "Pictures/Photos Library.photoslibrary", "messages": HOME / "Library/Messages"}


def _readable_size(p: Path) -> int | None:
    """Taille si macOS laisse lire le dossier, sinon None (accès complet au disque non accordé)."""
    if not p.exists():
        return 0
    try:
        os.listdir(p)
    except OSError:
        return None
    return actions.tree_size(p, time.time() + 10)


def media_space(vols: list) -> dict:
    """Poids de Photos et Messages. Lecture seule : on n'écrit jamais dans ces bibliothèques."""
    out = {k: _readable_size(p) for k, p in MEDIA.items()}
    out["hidden_max"] = None
    if None in (out["photos"], out["messages"]):
        data = next((v["size"] for v in vols if v["role"] == "Data"), 0)
        seen = sum(actions.tree_size(Path(r), time.time() + 8) for r in
                   (HOME, Path("/Applications"), Path("/Library"), Path("/private/var"),
                    Path("/System/Volumes/Data/System/Library/AssetsV2")))
        out["hidden_max"] = max(0, data - seen)
    return out


# ---------------------------------------------------------------- mémoire gaspillée
APPLE_PREFIXES = ("/System/", "/usr/", "/Library/Apple/", "/sbin/", "/bin/")


def restart_advice(up_days: float | None, swap: float, swap_warn_gb: float) -> dict | None:
    """Conseil de redémarrage : 5 jours d'activité avec du swap (la moitié du seuil « attention » de la note de santé,
    donc 2 Go sur un Mac de 8 Go où le swap est normal), ou 14 jours tout court."""
    if up_days is None:
        return None
    big = swap >= swap_warn_gb / 2 * GB
    if not ((up_days >= 5 and big) or up_days >= 14):
        return None
    return {"up_days": round(up_days, 1), "swap": swap,
            "why": f"Ton Mac tourne depuis {up_days:.0f} jours et utilise {swap / GB:.1f} Go de swap : "
                   "un redémarrage rend toute la mémoire et vide les fichiers temporaires."
                   if big else f"Ton Mac tourne depuis {up_days:.0f} jours : un redémarrage remet tout à neuf."}


def ram_waste(latest: dict | None, growing: list[dict], swap_warn_gb: float = 2.0) -> dict:
    me = os.getpid()
    rows = actions.ps_table()
    gui = actions.list_gui_apps()
    gui_bundles = [a["bundle"] for a in gui if a.get("bundle")]
    # programmes de fond : pas dans une appli ouverte, pas de macOS, pas Auspex, au moins 40 Mo
    agents = {it["pid"]: it for it in actions.startup_items() if it.get("pid")}
    bg = []
    for r in rows:
        cmd = r["cmd"]
        if r["uid"] != os.getuid() and r["pid"] not in agents:
            continue
        if cmd.startswith(APPLE_PREFIXES) or "/Auspex" in cmd or r["pid"] == me or r["rss"] < 40 * 1024 ** 2:
            continue
        if any(cmd.startswith(b + "/") for b in gui_bundles):
            continue
        ag = agents.get(r["pid"])
        m = re.search(r"/([^/]+)\.app/", cmd)
        name = m.group(1) if m else Path(cmd).name
        bg.append({"name": name, "pid": r["pid"], "rss": r["rss"], "cpu": r["cpu"], "path": cmd.replace(str(HOME), "~", 1),
                   "label": ag["label"] if ag else None, "can_disable": bool(ag) and ag["scope"] != "système (root)"})
    bg.sort(key=lambda x: -x["rss"])
    # redémarrage conseillé ?
    mem = (latest or {}).get("mem") or {}
    swap = mem.get("swap_used") or 0
    boot = ((latest or {}).get("inv") or {}).get("boot")
    up_days = (time.time() - boot) / 86400 if boot else None
    restart = restart_advice(up_days, swap, swap_warn_gb)
    return {"growing": growing, "background": bg[:12], "bg_total": sum(b["rss"] for b in bg),
            "restart": restart, "up_days": None if up_days is None else round(up_days, 1), "swap": swap}


def restart_mac() -> tuple[bool, str]:
    """Redémarrage normal : macOS demande aux applis d'enregistrer, comme le menu Pomme."""
    r = subprocess.run(["/usr/bin/osascript", "-e", 'tell application "System Events" to restart'],
                       capture_output=True, text=True, timeout=30)
    return r.returncode == 0, "Redémarrage demandé." if r.returncode == 0 else "macOS a refusé : " + r.stderr.strip()[:150]


# ---------------------------------------------------------------- ce que coûte Auspex
_self_prev: dict = {}


def _cpu_secs(t: str) -> float:
    # « 1:23.45 » ou « 1-02:03:04 » (ps -o time)
    days = 0
    if "-" in t:
        d, t = t.split("-", 1)
        days = int(d)
    parts = [float(x) for x in t.split(":")]
    secs = 0.0
    for x in parts:
        secs = secs * 60 + x
    return days * 86400 + secs


def self_cost(log_dir: Path | None, pace_state: dict) -> dict:
    me = os.getpid()
    out = subprocess.run(["/bin/ps", "-axo", "pid=,ppid=,rss=,time=,comm="], capture_output=True, text=True, timeout=10).stdout
    procs = {}
    for ln in out.splitlines():
        p = ln.split(None, 4)
        if len(p) == 5 and p[0].isdigit():
            procs[int(p[0])] = {"ppid": int(p[1]), "rss": int(p[2]) * 1024, "cpu_s": _cpu_secs(p[3]), "cmd": p[4]}
    parts = []
    if me in procs:
        parts.append(("Moteur (serveur)", me))
        par = procs[me]["ppid"]
        if par in procs and procs[par]["cmd"].endswith("/Auspex"):
            parts.append(("App et icône", par))
        for pid, r in procs.items():
            if r["ppid"] == me and Path(r["cmd"]).name not in ("ps", "lsof", "nettop", "codesign", "mdfind", "diskutil"):
                parts.append(("Capteurs (" + Path(r["cmd"]).name + ")", pid))
    now = time.time()
    rows = []
    for name, pid in parts:
        r = procs[pid]
        prev = _self_prev.get(pid)
        pct = None
        if prev and now - prev[0] > 1:
            pct = round(100 * (r["cpu_s"] - prev[1]) / (now - prev[0]), 2)
        _self_prev[pid] = (now, r["cpu_s"])
        rows.append({"name": name, "rss": r["rss"], "cpu_pct": pct})
    logs = 0
    if log_dir and log_dir.is_dir():
        logs = actions.tree_size(log_dir, time.time() + 5)
    engine = [r for r in rows if not r["name"].startswith("App")]
    rss = sum(r["rss"] for r in engine)
    cpu = sum(r["cpu_pct"] or 0 for r in engine) if all(r["cpu_pct"] is not None for r in engine) else None
    return {"parts": rows, "rss_total": sum(r["rss"] for r in rows), "engine_rss": rss, "engine_cpu": cpu,
            "budget": BUDGET, "idle": pace_state.get("idle"), "logs_size": logs,
            "within": rss <= BUDGET["rss_mb"] * 1024 ** 2}
