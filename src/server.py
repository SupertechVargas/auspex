#!/usr/bin/env python3
"""
Auspex — tableau de bord temps réel et nettoyage pour Mac Apple Silicon.

Bibliothèque standard Python uniquement (Python 3.9 de macOS suffit).
Sources de mesure :
  - macmon (https://github.com/vladkens/macmon, MIT), binaire dans ./bin :
    températures, charge par cœur, GPU, mémoire, consommation, débits, ventilateurs, batterie.
  - smartctl (smartmontools, optionnel) : santé du SSD.
  - shutil.disk_usage, ping de la box, connexion TCP vers Internet, ps.

Sécurité :
  - écoute uniquement sur 127.0.0.1 ; l'en-tête Host est vérifié (anti « DNS rebinding ») ;
  - toute requête /api et le flux /stream exigent un jeton aléatoire (32 octets) tiré au lancement.
    Il n'est JAMAIS servi par HTTP : l'app le passe à sa page directement, le mode navigateur
    l'ouvre dans l'adresse (#t=…, partie jamais envoyée au réseau). Ni un site web, ni un autre
    compte de ce Mac qui se connecterait au port local ne peut donc lire des données ou agir ;
  - les POST vérifient en plus l'origine ; en-têtes CSP stricts sur la page ;
  - les actions elles-mêmes sont dans actions.py (Corbeille uniquement, pas de sudo).

Lancement :
  python3 server.py               # mesures réelles
  python3 server.py --demo        # données simulées
  python3 server.py --log logs    # + journal CSV quotidien
"""
from __future__ import annotations

import argparse
import hashlib
import ipaddress
import atexit
import collections
import csv
import json
import math
import os
import queue
import random
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))  # nécessaire avec « python3 -I »
import actions
import authz
import hw  # noqa: E402
import inventory  # noqa: E402
import uninstall  # noqa: E402
import checkup  # noqa: E402
import diag  # noqa: E402
import extras  # noqa: E402
import pace  # noqa: E402
import care  # noqa: E402
import dupes  # noqa: E402
import hmac  # noqa: E402
import history  # noqa: E402
import errlog  # noqa: E402

STARTED = time.time()
import settings  # noqa: E402

IS_MAC = sys.platform == "darwin"
VERSION = "6.5.1"

DEFAULT_CONFIG = {
    "interval_ms": 1000,
    "port": 8765,
    "internet_host": "1.1.1.1",
    "internet_port": 443,
    "speedtest_url": "https://speed.cloudflare.com/__down?bytes=25000000",
    "log_days": 14,                  # les journaux CSV plus vieux sont effacés (≈ 13 Mo par jour)
    "thresholds": {
        "cpu_temp": [90, 100],
        "gpu_temp": [90, 100],
        "ssd_temp": [60, 70],
        "disk_used_pct": [85, 92],
        "disk_free_gb_min": 30,
        "swap_gb": [2, 6],
        "net_loss_pct": [5, 30],
        "inet_ms": [150, 400],
        "ssd_wear_pct": [70, 90],
    },
}


def load_config() -> dict:
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    path = HERE / "config.json"
    if path.exists():
        try:
            user = json.loads(path.read_text(encoding="utf-8"))
            th = user.pop("thresholds", {})
            cfg.update(user)
            cfg["thresholds"].update(th)
        except Exception as e:  # noqa: BLE001
            print(f"[config] config.json ignoré : {e}", file=sys.stderr)
    return cfg


def assets_version() -> str:
    """Change dès qu'un fichier de l'interface est modifié : la page se recharge alors d'elle-même."""
    try:
        web = HERE / "web"
        files = [web / f for f in ("index.html", "tokens.css", "app.css", "app.js", "dash.css", "dash.js", "i18n.js",
                                   "boot.js", "layouts.css", "layouts.js")]
        files += [web / "widgets" / f for k in ("js", "css") for f in widget_files(web)[k]]
        return str(int(max(f.stat().st_mtime for f in files)))
    except OSError:
        return ""


def _bin_trusted(p: Path) -> bool:
    """Le binaire doit t'appartenir, ne pas être modifiable par d'autres, et (s'il est listé) avoir
    l'empreinte SHA-256 notée dans bin/SHA256SUMS : un binaire remplacé n'est pas lancé."""
    try:
        st = p.stat()
        if st.st_uid != os.getuid() or st.st_mode & 0o022 or p.is_symlink():
            return False
        sums = HERE / "bin" / "SHA256SUMS"
        if sums.exists():
            want = {ln.split()[1].lstrip("*"): ln.split()[0] for ln in sums.read_text().splitlines() if len(ln.split()) == 2}
            if p.name in want:
                h = hashlib.sha256(p.read_bytes()).hexdigest()
                return secrets.compare_digest(h, want[p.name])
        return True
    except OSError:
        return False


def find_bin(name: str) -> str | None:
    local = HERE / "bin" / name
    if local.exists():
        return str(local) if os.access(local, os.X_OK) and _bin_trusted(local) else None
    for d in ("/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/usr/local/sbin"):
        c = Path(d) / name
        if c.exists():
            return str(c)
    return None


# --------------------------------------------------------------------------
# Collecteurs
# --------------------------------------------------------------------------
class State:
    def __init__(self):
        self.lock = threading.Lock()
        self.macmon: dict | None = None
        self.macmon_status = "démarrage"
        self.macmon_ts = 0.0
        self.disk: dict = {}
        self.smart: dict | None = None
        self.smart_status = "non vérifié"
        self.net: dict = {}
        self.hw: dict = {}
        self.inv: dict = {}

    def set(self, **kw):
        with self.lock:
            for k, v in kw.items():
                setattr(self, k, v)


CHILDREN: list[subprocess.Popen] = []


class MacmonReader(threading.Thread):
    def __init__(self, state: State, interval_ms: int):
        super().__init__(daemon=True)
        self.state, self.interval_ms = state, interval_ms

    def run(self):
        backoff = 2
        while True:
            exe = find_bin("macmon")
            if not exe:
                local = HERE / "bin" / "macmon"
                self.state.set(macmon_status="macmon refusé : empreinte ou droits incorrects (voir bin/SHA256SUMS)"
                               if local.exists() else "macmon introuvable (dossier bin/ ou brew install macmon)")
                time.sleep(10)
                continue
            want = self.interval_ms if not pace.idle() else max(self.interval_ms, 5000)
            cmd = [exe, "pipe", "-i", str(want), "--soc-info"]
            try:
                proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                        text=True, bufsize=1)
                CHILDREN.append(proc)
                started = time.time()
                self.state.set(macmon_ts=started)

                # Chien de garde : si macmon se fige (vivant mais muet 20 s), on le relance.
                def watchdog(pr=proc, t0=started, iv=want):
                    while pr.poll() is None:
                        time.sleep(2)
                        if pr.poll() is None and (max(self.interval_ms, 5000) if pace.idle() else self.interval_ms) != iv:
                            pr.terminate()      # on change de rythme : relance avec le bon intervalle
                            return
                        with self.state.lock:
                            ts = self.state.macmon_ts or t0
                        if pr.poll() is None and time.time() - ts > max(20, 4 * iv / 1000):
                            self.state.set(macmon_status="macmon figé : relance")
                            pr.kill()
                            return
                threading.Thread(target=watchdog, daemon=True).start()
                for line in proc.stdout:  # type: ignore[union-attr]
                    line = line.strip()
                    if not line.startswith("{"):
                        continue
                    try:
                        self.state.set(macmon=json.loads(line), macmon_status="ok", macmon_ts=time.time())
                        backoff = 2
                    except json.JSONDecodeError:
                        pass
                code = proc.wait()
                if proc in CHILDREN:
                    CHILDREN.remove(proc)
                if code in (-15, 143):          # arrêté par nous pour changer de rythme : relance immédiate
                    continue
                self.state.set(macmon_status=f"macmon arrêté (code {code}) : relance automatique")
                if time.time() - started > 60:
                    backoff = 2   # il a bien tourné : relance rapide
            except Exception as e:  # noqa: BLE001
                self.state.set(macmon_status=f"erreur macmon : {e}")
                errlog.report("mesures de la puce (macmon)", e)
            time.sleep(backoff)
            backoff = min(backoff * 2, 30)


class DiskReader(threading.Thread):
    def __init__(self, state: State):
        super().__init__(daemon=True)
        self.state = state
        self.wake = threading.Event()
        pace.wake_with(self.wake)

    @staticmethod
    def data_volume() -> str:
        p = "/System/Volumes/Data"
        return p if os.path.isdir(p) else "/"

    def read_smart(self):
        # 1) lecteur natif d'Auspex (bin/ssdsmart, interface NVMe SMART d'Apple) : sans droits administrateur
        nat = find_bin("ssdsmart")
        if nat:
            try:
                j = json.loads(subprocess.run([nat], capture_output=True, text=True, timeout=10).stdout or "{}")
            except Exception as e:  # noqa: BLE001
                j = {"error": str(e)}
            if "error" not in j and j.get("wear_pct") is not None:
                self.state.set(smart={
                    "model": j.get("model"), "firmware": j.get("firmware"), "source": "natif",
                    "passed": j.get("critical_warning") == 0 and (j.get("spare") or 0) >= (j.get("spare_threshold") or 0),
                    "temp": j.get("temp_c"), "wear_pct": j.get("wear_pct"),
                    "spare_pct": j.get("spare"), "spare_threshold": j.get("spare_threshold"),
                    "critical_warning": j.get("critical_warning"), "media_errors": j.get("media_errors"),
                    "error_log_entries": j.get("error_log_entries"), "unsafe_shutdowns": j.get("unsafe_shutdowns"),
                    "power_cycles": j.get("power_cycles"), "power_on_hours": j.get("power_on_hours"),
                    "written_tb": round(j["written_bytes"] / 1e12, 2), "read_tb": round(j["read_bytes"] / 1e12, 2),
                }, smart_status="ok")
                return
        # 2) smartctl s'il est installé
        exe = find_bin("smartctl")
        if not exe:
            self.state.set(smart=None, smart_status="smartctl absent (brew install smartmontools)")
            return
        try:
            out = subprocess.run([exe, "-a", "-j", "disk0"], capture_output=True, text=True, timeout=20)
            j = json.loads(out.stdout or "{}")
        except Exception as e:  # noqa: BLE001
            self.state.set(smart=None, smart_status=f"erreur smartctl : {e}")
            return
        log = j.get("nvme_smart_health_information_log") or {}
        if not log and "temperature" not in j:
            msgs = [m.get("string", "") for m in j.get("smartctl", {}).get("messages", [])]
            self.state.set(smart=None, smart_status="SMART indisponible " + " ".join(msgs)[:150])
            return
        unit = 512_000  # 1 « data unit » NVMe = 1000 × 512 octets
        smart = {
            "model": j.get("model_name"),
            "passed": (j.get("smart_status") or {}).get("passed"),
            "temp": (j.get("temperature") or {}).get("current", log.get("temperature")),
            "wear_pct": log.get("percentage_used"),
            "spare_pct": log.get("available_spare"),
            "critical_warning": log.get("critical_warning"),
            "media_errors": log.get("media_errors"),
            "unsafe_shutdowns": log.get("unsafe_shutdowns"),
            "power_on_hours": log.get("power_on_hours") or (j.get("power_on_time") or {}).get("hours"),
            "written_tb": round(log["data_units_written"] * unit / 1e12, 2) if "data_units_written" in log else None,
            "read_tb": round(log["data_units_read"] * unit / 1e12, 2) if "data_units_read" in log else None,
        }
        self.state.set(smart=smart, smart_status="ok")

    purge_t, purgeable = 0.0, None
    JXA_IMPORTANT = ('ObjC.import("Foundation"); function run(a) { var r = $.NSURL.fileURLWithPath(a[0])'
                     '.resourceValuesForKeysError($(["NSURLVolumeAvailableCapacityForImportantUsageKey"]), null);'
                     ' return r ? String(r.objectForKey("NSURLVolumeAvailableCapacityForImportantUsageKey").js) : ""; }')

    @classmethod
    def read_purgeable(cls, vol: str, free: int):
        """Place que macOS peut libérer tout seul (caches iCloud, instantanés…) : ce que le Finder ajoute à l'espace libre."""
        try:
            out = subprocess.run(["/usr/bin/osascript", "-l", "JavaScript", "-e", cls.JXA_IMPORTANT, vol],
                                 capture_output=True, text=True, timeout=10).stdout.strip()
            v = int(float(out)) - free
            return v if v > 0 else 0
        except Exception:  # noqa: BLE001
            return None

    def refresh(self):
        try:
            vol = self.data_volume()
            u = shutil.disk_usage(vol)
            if time.time() - self.purge_t > 60 and not pace.idle():      # affichée seulement : inutile page fermée
                self.purge_t, self.purgeable = time.time(), self.read_purgeable(vol, u.free)
            self.state.set(disk={"volume": vol, "total": u.total, "used": u.total - u.free, "free": u.free,
                                 "purgeable": self.purgeable})
        except Exception as e:  # noqa: BLE001
            errlog.report("lecture du disque", e)

    def run(self):
        last_smart = 0.0
        while True:
            self.refresh()
            if time.time() - last_smart > 60:
                self.read_smart()
                last_smart = time.time()
            self.wake.wait(pace.every(5, 30))
            self.wake.clear()


class NetReader(threading.Thread):
    """Box (ping) puis Internet (TCP 443) : localise une panne."""

    def __init__(self, state: State, host: str, port: int):
        super().__init__(daemon=True)
        self.state, self.host, self.port = state, host, port
        self.gw_hist: collections.deque = collections.deque(maxlen=30)
        self.inet_hist: collections.deque = collections.deque(maxlen=30)
        self.gateway: str | None = None
        self.iface: str | None = None
        self.gw_checked = 0.0

    def find_gateway(self):
        try:
            out = subprocess.run(["/sbin/route", "-n", "get", "default"], capture_output=True, text=True,
                                 timeout=3).stdout
            gw = re.search(r"gateway:\s*(\S+)", out)
            itf = re.search(r"interface:\s*(\S+)", out)
            return (gw.group(1) if gw else None), (itf.group(1) if itf else None)
        except Exception:  # noqa: BLE001
            return None, None

    @staticmethod
    def ping(host: str) -> float | None:
        try:
            ipaddress.ip_address(host)   # jamais une option ou un nom arbitraire passé à ping
        except ValueError:
            return None
        try:
            out = subprocess.run(["/sbin/ping", "-c", "1", "-W", "1000", host], capture_output=True,
                                 text=True, timeout=3).stdout
            m = re.search(r"time[=<]([\d.]+)\s*ms", out)
            return float(m.group(1)) if m else None
        except Exception:  # noqa: BLE001
            return None

    def tcp(self) -> float | None:
        t0 = time.perf_counter()
        try:
            with socket.create_connection((self.host, self.port), timeout=2):
                return (time.perf_counter() - t0) * 1000
        except OSError:
            return None

    @staticmethod
    def stats(h) -> dict:
        ok = [x for x in h if x is not None]
        if not h:
            return {"ms": None, "loss_pct": None, "jitter_ms": None}
        jitter = None
        if len(ok) >= 2:
            jitter = sum(abs(a - b) for a, b in zip(ok, ok[1:])) / (len(ok) - 1)
        return {"ms": h[-1], "loss_pct": round(100 * (len(h) - len(ok)) / len(h), 1),
                "jitter_ms": round(jitter, 1) if jitter is not None else None}

    def run(self):
        while True:
            if time.time() - self.gw_checked > 30 or not self.gateway:
                self.gateway, self.iface = self.find_gateway()
                self.gw_checked = time.time()
            self.gw_hist.append(self.ping(self.gateway) if self.gateway else None)
            self.inet_hist.append(self.tcp())
            self.state.set(net={"gateway": self.gateway, "iface": self.iface,
                                "gw": self.stats(self.gw_hist), "inet": self.stats(self.inet_hist),
                                "inet_target": f"{self.host}:{self.port}"})
            pace.sleep(2, 10)


class DemoReader(threading.Thread):
    def __init__(self, state: State, interval_ms: int):
        super().__init__(daemon=True)
        self.state, self.dt = state, interval_ms / 1000

    def run(self):
        t = 0.0
        while True:
            t += self.dt
            load = 0.5 + 0.45 * math.sin(t / 15)
            jit = lambda a: a * (0.85 + 0.3 * random.random())  # noqa: E731
            core = lambda base: {"freq_mhz": int(jit(base)), "active_ratio": min(1, jit(load))}  # noqa: E731
            gb = 1024 ** 3
            m = {
                "soc": {"chip_name": "Apple M2 (démo)", "mac_model": "Mac (démo)", "memory_gb": 8, "gpu_cores": 10,
                        "cpu_tiers": [{"label": "E", "cores": 4, "freqs": [600, 2424]},
                                      {"label": "P", "cores": 4, "freqs": [660, 3504]}],
                        "gpu_freqs": [0, 1398]},
                "temp": {"cpu_temp_avg": 45 + 45 * load + random.random() * 2, "gpu_temp_avg": 40 + 30 * load},
                "memory": {"ram_total": 8 * gb, "ram_usage": int((6.2 + load) * gb), "swap_total": 4 * gb,
                           "swap_usage": int((1 + 2 * load) * gb), "pressure_level": 1 if load > 0.85 else 0,
                           "pressure_percent": int(30 + 50 * load)},
                "fans": [{"name": "fan0", "rpm": int(1200 + 3500 * max(0, load - 0.4)), "max_rpm": 7199}],
                "cpu_active_ratio": load,
                "cpu_tiers": [
                    {"label": "E", "freq_mhz": 2000, "active_ratio": jit(load), "cores": [core(2000) for _ in range(4)]},
                    {"label": "P", "freq_mhz": 3200, "active_ratio": jit(load * .8), "cores": [core(3200) for _ in range(4)]},
                ],
                "gpu_freq_mhz": int(400 + 900 * load), "gpu_active_ratio": load * .6,
                "cpu_power": jit(1 + 8 * load), "gpu_power": jit(0.2 + 3 * load), "ane_power": 0.0,
                "chip_power": jit(2 + 11 * load), "sys_power": jit(6 + 14 * load), "ram_power": 0.3,
                "dc_in_power": 30.0, "net_in": int(jit(2e6 * load)), "net_out": int(jit(3e5)),
                "disk_read": int(jit(5e7 * load)), "disk_write": int(jit(2e7 * load)), "uptime": int(86400 + t),
                "battery_percent": 82, "battery_charging": True, "battery_plugged": True,
                "gpu_mem_alloc": int(2.1 * gb), "gpu_mem_in_use": int((0.6 + load) * gb),
            }
            self.state.set(
                macmon=m, macmon_status="démo", macmon_ts=time.time(),
                disk={"volume": "/System/Volumes/Data", "total": 245 * 10**9, "used": int(163e9), "free": int(82e9)},
                smart=None, smart_status="démo",
                net={"gateway": "192.168.1.1", "iface": "en0", "inet_target": "1.1.1.1:443",
                     "gw": {"ms": jit(4), "loss_pct": 0, "jitter_ms": 1.2},
                     "inet": {"ms": jit(25 + 30 * load), "loss_pct": 0, "jitter_ms": 4.4}},
            )
            time.sleep(self.dt)


# --------------------------------------------------------------------------
# Instantané + alertes
# --------------------------------------------------------------------------
def build_snapshot(st: State, cfg: dict) -> dict:
    with st.lock:
        m = st.macmon or {}
        disk, smart, net, hw, inv = dict(st.disk), st.smart, dict(st.net), dict(st.hw), dict(st.inv)
        status = {"macmon": st.macmon_status, "smart": st.smart_status}
        stale = st.macmon_ts and time.time() - st.macmon_ts > 10
    if stale:
        status["macmon"] = "pas de nouvelle mesure depuis plus de 10 s"
    th = cfg["thresholds"]
    temp, mem, soc = m.get("temp") or {}, m.get("memory") or {}, m.get("soc") or {}
    soc_tiers = {t.get("label"): t for t in soc.get("cpu_tiers", [])}

    snap = {
        "ts": time.time(),
        "status": status,
        "soc": {"chip": soc.get("chip_name"), "model": soc.get("mac_model"), "mem_gb": soc.get("memory_gb"),
                "gpu_cores": soc.get("gpu_cores")},
        "temp": {"cpu": temp.get("cpu_temp_avg"), "gpu": temp.get("gpu_temp_avg"),
                 "ssd": smart.get("temp") if smart else None},
        "cpu": {
            "usage": m.get("cpu_active_ratio"), "power": m.get("cpu_power"),
            "tiers": [{"label": t.get("label"), "freq": t.get("freq_mhz"), "usage": t.get("active_ratio"),
                       "fmax": max((soc_tiers.get(t.get("label")) or {}).get("freqs") or [0]),
                       "cores": [{"u": c.get("active_ratio"), "f": c.get("freq_mhz")} for c in t.get("cores", [])]}
                      for t in m.get("cpu_tiers", [])],
        },
        "gpu": {"usage": m.get("gpu_active_ratio"), "freq": m.get("gpu_freq_mhz"),
                "fmax": max(soc.get("gpu_freqs") or [0]), "power": m.get("gpu_power"),
                "mem_used": m.get("gpu_mem_in_use"), "mem_alloc": m.get("gpu_mem_alloc")},
        "mem": {"total": mem.get("ram_total"), "used": mem.get("ram_usage"),
                "swap_total": mem.get("swap_total"), "swap_used": mem.get("swap_usage"),
                "pressure_pct": mem.get("pressure_percent"), "pressure_level": mem.get("pressure_level")},
        "disk": {**disk, "read_bps": m.get("disk_read"), "write_bps": m.get("disk_write"), "smart": smart},
        "net": {**net, "in_bps": m.get("net_in"), "out_bps": m.get("net_out")},
        "power": {"chip": m.get("chip_power"), "sys": m.get("sys_power"), "cpu": m.get("cpu_power"),
                  "gpu": m.get("gpu_power"), "ane": m.get("ane_power"), "ram": m.get("ram_power"),
                  "dc_in": m.get("dc_in_power"), "battery_pct": m.get("battery_percent"),
                  "charging": m.get("battery_charging"), "plugged": m.get("battery_plugged")},
        "hw": hw,
        "inv": inv,
        "fans": m.get("fans") or [],
        "uptime": m.get("uptime"),
        "th": th,
    }

    alerts: list[dict] = []

    def lvl(value, pair, key, label, unit="", fmt="{:.0f}"):
        if value is None:
            return
        if value >= pair[1]:
            alerts.append({"key": key, "level": "crit", "msg": f"{label} {fmt.format(value)}{unit} (seuil {pair[1]}{unit})"})
        elif value >= pair[0]:
            alerts.append({"key": key, "level": "warn", "msg": f"{label} {fmt.format(value)}{unit} (seuil {pair[0]}{unit})"})

    lvl(snap["temp"]["cpu"], th["cpu_temp"], "cpu_temp", "Température CPU", "°C")
    lvl(snap["temp"]["gpu"], th["gpu_temp"], "gpu_temp", "Température GPU", "°C")
    lvl(snap["temp"]["ssd"], th["ssd_temp"], "ssd_temp", "Température SSD", "°C")
    if disk.get("total"):
        lvl(100 * disk["used"] / disk["total"], th["disk_used_pct"], "disk_pct", "SSD rempli à", "%")
        free_gb = disk["free"] / 1e9
        if free_gb < th["disk_free_gb_min"]:
            alerts.append({"key": "disk_free", "level": "warn", "msg": f"Seulement {free_gb:.0f} Go libres sur le SSD"})
    if mem.get("swap_usage") is not None:
        lvl(mem["swap_usage"] / 1024**3, checkup.swap_limits(th["swap_gb"], mem.get("ram_total"), cfg.get("swap_manual")), "swap", "Swap utilisé", " Go", "{:.1f}")
    pl = mem.get("pressure_level")
    top = [a for a in ((inv or {}).get("top_apps") or []) if a.get("quittable")]
    who = f" : {top[0]['name']} prend le plus ({top[0]['rss'] / 1024**3:.1f} Go), la fermer libère le plus de place" if top else ""
    if pl == 2:
        alerts.append({"key": "pressure", "level": "crit", "view": "memory", "msg": "Pression mémoire critique" + who})
    elif pl == 1:
        alerts.append({"key": "pressure", "level": "warn", "view": "memory", "msg": "Pression mémoire élevée" + who})
    if smart:
        lvl(smart.get("wear_pct"), th["ssd_wear_pct"], "ssd_wear", "Usure SSD", "%")
        if smart.get("critical_warning"):
            alerts.append({"key": "smart", "level": "crit", "msg": f"SSD : avertissement critique SMART {smart['critical_warning']}"})
        if smart.get("passed") is False:
            alerts.append({"key": "smart", "level": "crit", "msg": "SSD : test SMART échoué"})
        if smart.get("media_errors"):
            alerts.append({"key": "smart_err", "level": "warn", "msg": f"SSD : {smart['media_errors']} erreurs média"})
    gw, inet = (net.get("gw") or {}), (net.get("inet") or {})
    if net:
        if inet.get("ms") is None:
            if not net.get("gateway"):
                alerts.append({"key": "net", "level": "crit", "msg": "Aucun réseau : le Mac n'est connecté à rien"})
            elif gw.get("ms") is not None:
                alerts.append({"key": "net", "level": "crit", "msg": "Internet injoignable alors que la box répond → box ou fournisseur"})
            else:
                alerts.append({"key": "net", "level": "crit", "msg": "Ni la box ni Internet ne répondent → Wi-Fi, câble ou box"})
        lvl(inet.get("ms"), th["inet_ms"], "inet_ms", "Latence Internet", " ms")
        lvl(inet.get("loss_pct"), th["net_loss_pct"], "inet_loss", "Pertes Internet", "%")
    # alertes tirées de l'inventaire (mises à jour toutes les 20 s)
    im = (inv or {}).get("mem") or {}
    so = (im.get("rates") or {}).get("swapout")
    if so is not None and so > 100 * 1024**2:
        alerts.append({"key": "swapout", "level": "warn", "view": "memory",
                       "msg": f"Le Mac écrit {so / 1024**2:.0f} Mo/min de mémoire sur le SSD : ferme une grosse appli"})
    for g in ((inv or {}).get("growing") or [])[:2]:
        alerts.append({"key": f"leak_{g['name']}", "level": "warn", "view": "memory",
                       "msg": f"{g['name']} grossit sans arrêt (+{g['grow'] / 1024**2:.0f} Mo en {g['minutes']} min) : la redémarrer libère sa mémoire"})
    cond = ((inv or {}).get("power") or {}).get("condition")
    if cond and str(cond).lower() not in ("normal", "good", "bon"):
        alerts.append({"key": "batt_cond", "level": "warn", "msg": f"Batterie : macOS indique « {cond} »"})
    if status["macmon"] not in ("ok", "démo"):
        alerts.append({"key": "macmon", "level": "warn", "msg": f"Capteurs : {status['macmon']}"})
    for g in cfg.get("_growth") or []:
        alerts.append({"key": "growth:" + g["path"][-60:], "level": "warn", "view": "storage",
                       "msg": f"{g['label']} a pris {g['per_week'] / 1024**3:.1f} Go en une semaine"})
    n = cfg.get("_notice")
    if n and time.time() < n["until"]:
        alerts.append({k: n[k] for k in ("key", "level", "msg", "view") if k in n})
    snap["alerts"] = alerts
    return snap


# --------------------------------------------------------------------------
# Diffusion + journal CSV
# --------------------------------------------------------------------------
def slim(s: dict) -> dict:
    """Ce que la page garde d'une mesure passée (ses courbes), et rien d'autre : 20 fois moins de mémoire."""
    def pick(d, *keys):
        return {k: (d or {}).get(k) for k in keys}
    m, n, p = s["mem"], s["net"], s["power"]
    return {"ts": s["ts"], "cpu": pick(s["cpu"], "usage"), "gpu": pick(s["gpu"], "usage"), "temp": s["temp"],
            "mem": pick(m, "pressure_pct", "swap_total", "swap_used"),
            "net": {**pick(n, "in_bps", "out_bps"), "gw": pick(n.get("gw"), "ms"), "inet": pick(n.get("inet"), "ms")},
            "power": pick(p, "sys", "chip", "plugged", "dc_in")}


class Hub:
    """Dernière mesure complète, les 300 précédentes allégées pour les courbes, et les pages à l'écoute."""

    def __init__(self):
        self.history: collections.deque = collections.deque(maxlen=300)      # HIST dans app.js
        self.snap: dict | None = None
        self.latest = "{}"
        self.clients: list[queue.Queue] = []
        self.lock = threading.Lock()

    def publish(self, snap: dict):
        data = json.dumps(snap, separators=(",", ":"))
        past = json.dumps(slim(snap), separators=(",", ":"))
        with self.lock:
            self.snap, self.latest = snap, data
            self.history.append(past)
            for q in list(self.clients):
                try:
                    q.put_nowait(data)
                except queue.Full:
                    pass

    def subscribe(self) -> queue.Queue:
        q: queue.Queue = queue.Queue(maxsize=50)
        with self.lock:
            self.clients.append(q)
        pace.viewer_in()
        return q

    def unsubscribe(self, q):
        with self.lock:
            if q in self.clients:
                self.clients.remove(q)
                pace.viewer_out()


CSV_COLS = ["horodatage", "temp_cpu", "temp_gpu", "temp_ssd", "cpu_pct", "gpu_pct", "gpu_mem_go",
            "ram_go", "swap_go", "pression_pct", "disque_libre_go", "lecture_mo_s", "ecriture_mo_s",
            "net_in_mo_s", "net_out_mo_s", "box_ms", "internet_ms", "pertes_pct", "puissance_puce_w", "alertes"]


def csv_row(s: dict) -> list:
    def r(v, k=1):
        return None if v is None else round(v, k)

    def mul(v, f):
        return None if v is None else v * f
    g = 1024 ** 3
    d, n = s["disk"], s["net"]
    return [
        datetime.fromtimestamp(s["ts"]).isoformat(timespec="seconds"),
        r(s["temp"]["cpu"]), r(s["temp"]["gpu"]), r(s["temp"]["ssd"]),
        r(mul(s["cpu"]["usage"], 100)), r(mul(s["gpu"]["usage"], 100)),
        r(mul(s["gpu"]["mem_used"], 1 / g), 2), r(mul(s["mem"]["used"], 1 / g), 2),
        r(mul(s["mem"]["swap_used"], 1 / g), 2), s["mem"]["pressure_pct"], r(mul(d.get("free"), 1e-9)),
        r(mul(d.get("read_bps"), 1e-6), 2), r(mul(d.get("write_bps"), 1e-6), 2),
        r(mul(n.get("in_bps"), 1e-6), 3), r(mul(n.get("out_bps"), 1e-6), 3),
        r((n.get("gw") or {}).get("ms")), r((n.get("inet") or {}).get("ms")), (n.get("inet") or {}).get("loss_pct"),
        r(s["power"]["chip"], 2), " | ".join(a["msg"] for a in s["alerts"]),
    ]


def prune_logs(log_dir: Path, days: int):
    """Supprime les CSV d'Auspex plus vieux que `days` jours (uniquement auspex_AAAA-MM-JJ.csv)."""
    limit = time.time() - days * 86400
    for f in log_dir.glob("auspex_????-??-??.csv"):
        try:
            if f.is_file() and not f.is_symlink() and f.stat().st_mtime < limit:
                f.unlink()
        except OSError:
            pass


CSV_BUF: list = []
LOG_DIR: list = [None]


def flush_csv(log_dir: Path | None):
    """Écrit d'un coup les lignes en attente (une écriture par minute au lieu d'une par seconde : moins d'usure du SSD)."""
    if not log_dir or not CSV_BUF:
        return
    rows, CSV_BUF[:] = list(CSV_BUF), []
    by_day: dict[str, list] = {}
    for day, row in rows:
        by_day.setdefault(day, []).append(row)
    for day, rs in by_day.items():
        f = log_dir / f"auspex_{day}.csv"
        new = not f.exists()
        with f.open("a", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh, delimiter=";")
            if new:
                w.writerow(CSV_COLS)
            w.writerows(rs)


def aggregator(st: State, hub: Hub, cfg: dict, log_dir: Path | None, hist=None):
    dt = cfg["interval_ms"] / 1000
    last_prune, last_flush = 0.0, time.time()
    while True:
        if log_dir and time.time() - last_prune > 3600:
            prune_logs(log_dir, max(1, int(cfg.get("log_days", 14))))
            last_prune = time.time()
        try:
            snap = build_snapshot(st, cfg)
            hub.publish(snap)
            if hist:
                hist.feed(snap)
            if log_dir and cfg.get("log_days", 14) > 0:
                CSV_BUF.append((f"{datetime.now():%Y-%m-%d}", csv_row(snap)))
                if time.time() - last_flush >= 60:
                    flush_csv(log_dir)
                    last_flush = time.time()
        except Exception as e:  # noqa: BLE001
            print(f"[agrégation] {e}", file=sys.stderr)
            errlog.report("agrégation des mesures", e)
        pace.sleep(dt, max(dt, 5))


# --------------------------------------------------------------------------
# Test de débit (déclenché à la main seulement)
# --------------------------------------------------------------------------
_speed_lock = threading.Lock()


def speedtest(url: str) -> dict:
    if not _speed_lock.acquire(blocking=False):
        return {"ok": False, "msg": "Un test est déjà en cours."}
    try:
        t0 = time.perf_counter()
        n = 0
        req = urllib.request.Request(url, headers={"User-Agent": "Auspex"})
        with urllib.request.urlopen(req, timeout=20) as r:
            ttfb = (time.perf_counter() - t0) * 1000
            t1 = time.perf_counter()
            while True:
                chunk = r.read(256 * 1024)
                if not chunk:
                    break
                n += len(chunk)
                if time.perf_counter() - t1 > 15:
                    break
        dt = max(time.perf_counter() - t1, 1e-3)
        return {"ok": True, "mbps": round(n * 8 / dt / 1e6, 1), "mb": round(n / 1e6, 1),
                "seconds": round(dt, 1), "ttfb_ms": round(ttfb)}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "msg": f"Test impossible : {e}"}
    finally:
        _speed_lock.release()


# --------------------------------------------------------------------------
# Serveur HTTP
# --------------------------------------------------------------------------
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
       "connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")

STATIC = {"/app.css": "text/css; charset=utf-8", "/app.js": "application/javascript; charset=utf-8",
          "/dash.css": "text/css; charset=utf-8", "/dash.js": "application/javascript; charset=utf-8",
          "/i18n.js": "application/javascript; charset=utf-8",
          "/tokens.css": "text/css; charset=utf-8", "/layouts.css": "text/css; charset=utf-8",
          "/boot.js": "application/javascript; charset=utf-8", "/layouts.js": "application/javascript; charset=utf-8",
          "/icon.png": "image/png",
          "/clean.js": "application/javascript; charset=utf-8", "/guide.js": "application/javascript; charset=utf-8"}
WIDGET_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}\.(js|css)$")


def widget_files(web: Path) -> dict:
    """Widgets livrés (web/widgets/*.js|css). Noms filtrés : rien d'autre n'est jamais servi."""
    out = {"js": [], "css": []}
    d = web / "widgets"
    if d.is_dir():
        for f in sorted(d.iterdir()):
            if f.is_file() and not f.is_symlink() and WIDGET_NAME.match(f.name):
                out[f.suffix[1:]].append(f.name)
    return out


def register_widgets(web: Path) -> bytes:
    """Ajoute les fichiers de widgets à la liste des fichiers publics ; renvoie /widgets/index.json."""
    files = widget_files(web)
    for kind, mime in (("js", "application/javascript; charset=utf-8"), ("css", "text/css; charset=utf-8")):
        for name in files[kind]:
            STATIC["/widgets/" + name] = mime
    return json.dumps(files).encode()


def care_measure(ctx: dict):
    """Mesure des dossiers, puis alertes « dossier qui grossit » (gardées jusqu'à la mesure suivante)."""
    w = ctx["folders"]
    w.measure()
    ctx["cfg"]["_growth"] = w.report().get("alerts") or []


def care_loop(ctx: dict):
    """Une mesure des dossiers par jour, et le nettoyage sans risque automatique si tu l'as activé."""
    time.sleep(900)            # jamais pendant le démarrage du Mac
    last_clean_file = (ctx["log_dir"] or HERE / "logs") / "last-clean.txt"
    while True:
        try:
            if ctx["folders"].due():
                care_measure(ctx)
            every = ctx["cfg"].get("auto_clean_days", 0)
            if every:
                try:
                    last = float(last_clean_file.read_text())
                except (OSError, ValueError):
                    last = 0.0
                if time.time() - last > every * 86400:
                    prev = care.safe_clean_preview()
                    r = care.safe_clean_run(None) if prev["count"] else {"ok": True, "freed": 0, "msg": "rien à enlever"}
                    last_clean_file.write_text(str(time.time()))
                    if ctx.get("history"):
                        ctx["history"].log_action("Nettoyage automatique", r["msg"], r["ok"])
                    if r.get("freed", 0) > 50 * 1024**2:
                        ctx["cfg"]["_notice"] = {"key": "autoclean", "level": "warn", "until": time.time() + 12 * 3600,
                                                 "view": "storage",
                                                 "msg": f"Nettoyage de la semaine : {r['freed'] / 1024**3:.1f} Go mis à la Corbeille. "
                                                        "Vide-la quand tu veux pour récupérer la place."}
        except Exception as e:  # noqa: BLE001
            errlog.report("entretien automatique", e)
        time.sleep(3600)


def dupes_loop(ctx: dict):
    """Analyse des doublons en fond, tous les N jours (réglable), seulement quand Auspex n'est pas regardé.
    Lecture lente et mémoire des empreintes : les fichiers inchangés ne sont jamais relus."""
    time.sleep(1200)           # jamais pendant le démarrage du Mac
    stamp = (ctx["log_dir"] or HERE / "logs") / "last-dupes.txt"
    while True:
        try:
            every = ctx["cfg"].get("auto_dupes_days", 1)
            if every and pace.idle() and not ctx["scanner"].running:
                try:
                    last = float(stamp.read_text())
                except (OSError, ValueError):
                    last = 0.0
                if time.time() - last > every * 86400:
                    groups = dupes.find_groups(gentle=True)
                    stamp.write_text(str(time.time()))
                    extra = sum(g["size"] * (len(g["files"]) - 1) for g in groups)
                    if extra >= 500 * 1024**2:
                        ctx["cfg"]["_notice"] = {"key": "dupes", "level": "warn", "until": time.time() + 12 * 3600,
                                                 "view": "storage",
                                                 "msg": f"Doublons trouvés : {extra / 1024**3:.1f} Go en copies identiques. "
                                                        "Détail dans Stockage › Analyser (une copie est toujours gardée)."}
        except Exception as e:  # noqa: BLE001
            errlog.report("doublons en fond", e)
        time.sleep(3600)


def auto_checkup(ctx: dict):
    """Bilan automatique (tous les N jours, réglable) ; prévient si la note baisse d'au moins 10 points."""
    time.sleep(600)   # jamais pendant le démarrage du Mac
    while True:
        cfg = ctx["cfg"]
        every = cfg.get("auto_checkup_days", 7)
        ck = ctx.get("checkup")
        if every and ck:
            last = (ck.status().get("result") or {})
            if not last.get("ts") or time.time() - last["ts"] > every * 86400:
                prev = last.get("score")
                ck.start()
                while ck.status()["running"]:
                    time.sleep(5)
                res = ck.status().get("result") or {}
                new = res.get("score")
                if prev is not None and new is not None and new <= prev - 10:
                    cfg["_notice"] = {"key": "checkup", "level": "warn", "until": time.time() + 6 * 3600, "view": "checkup",
                                      "msg": f"Note de santé en baisse : {new}/100 (avant {prev}). Détail : page Bilan de santé"}
                elif new is not None:
                    # rappel d'entretien : le geste qui rapporte le plus de points, s'il y en a un
                    todo = sorted((c for c in res.get("checks") or [] if c.get("lost")), key=lambda c: -c["lost"])
                    tip = f" À faire : {todo[0]['title'].lower()} ({todo[0]['advice'].split('.')[0]})." if todo else " Rien à faire."
                    cfg["_notice"] = {"key": "maintenance", "level": "warn", "until": time.time() + 12 * 3600, "view": "checkup",
                                      "msg": f"Entretien de la semaine : note {new}/100.{tip}"}
        time.sleep(3600)


def machine_info() -> dict:
    """Modèle, puce, mémoire, version de macOS (sans numéro de série : donnée personnelle)."""
    def sysctl(k):
        try:
            return subprocess.run(["/usr/sbin/sysctl", "-n", k], capture_output=True, text=True, timeout=5).stdout.strip()
        except Exception:  # noqa: BLE001
            return ""
    try:
        ver = subprocess.run(["/usr/bin/sw_vers", "-productVersion"], capture_output=True, text=True, timeout=5).stdout.strip()
        build = subprocess.run(["/usr/bin/sw_vers", "-buildVersion"], capture_output=True, text=True, timeout=5).stdout.strip()
    except Exception:  # noqa: BLE001
        ver = build = ""
    mem = sysctl("hw.memsize")
    return {"model": sysctl("hw.model"), "chip": sysctl("machdep.cpu.brand_string"),
            "mem_gb": round(int(mem) / 1024 ** 3) if mem.isdigit() else None,
            "macos": f"macOS {ver} ({build})" if ver else "", "host": socket.gethostname().split(".")[0]}


def build_report(ctx: dict) -> dict:
    h = ctx.get("history")
    latest = ctx["latest"]() or {}
    b = ((latest.get("hw") or {}).get("battery")) or {}
    log = h.battery_log() if h else []
    d = diag.summary(30)
    return {"ts": time.time(), "version": VERSION, "machine": machine_info(), "now": latest,
            "checkup": ctx["checkup"].status().get("result"),
            "stats7": h.temp_stats(7) if h else {}, "stats30": h.temp_stats(30) if h else {},
            "battery": {"now": b, "projection": history.battery_projection(log, b.get("cycles"), b.get("cycles_design"))},
            "diag": {"count": d["count"], "unexpected": d["unexpected"], "hogs": d["hogs"][:6]},
            "outages": h.outages(30) if h else [], "energy": h.energy_top(24 * 7, 6) if h else {"items": []},
            "actions": h.actions(30) if h else []}


def make_handler(hub: Hub, ctx: dict):
    web = HERE / "web"
    widgets_index = register_widgets(web)
    token = ctx["token"]
    port = ctx["port"]
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    allowed_origins = {f"http://{h}" for h in allowed_hosts}
    scanner: actions.Scanner = ctx["scanner"]
    disk_reader: DiskReader | None = ctx.get("disk_reader")

    class H(BaseHTTPRequestHandler):
        server_version = "Auspex"
        sys_version = ""
        timeout = 60   # une connexion muette ne bloque pas un fil indéfiniment

        def log_message(self, *a):
            pass

        def _send(self, code, body: bytes, ctype="application/json"):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Security-Policy", CSP)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _json(self, obj, code=200):
            self._send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"))

        def _token_ok(self) -> bool:
            """Jeton dans l'en-tête X-Auspex-Token (ou ?t= pour le flux, EventSource n'ayant pas d'en-têtes)."""
            sent = self.headers.get("X-Auspex-Token", "")
            parts = urllib.parse.urlsplit(self.path)
            if not sent and parts.path == "/stream":   # ?t= accepté seulement pour le flux
                q = urllib.parse.parse_qs(parts.query)
                sent = (q.get("t") or [""])[0]
            if secrets.compare_digest(sent.encode("utf-8", "replace"), token.encode()):
                return True
            self._send(403, b"Jeton invalide", "text/plain")
            return False

        def _host_ok(self) -> bool:
            if self.headers.get("Host") not in allowed_hosts:
                self._send(403, b"Host refuse", "text/plain")
                return False
            return True

        # ---------------- GET : lecture seule
        def do_GET(self):  # noqa: N802
            if not self._host_ok():
                return
            path = self.path.split("?")[0]
            # Fichiers de l'interface et /api/ping : publics (aucune donnée) ; tout le reste : jeton.
            # /api/widget : quelques chiffres en lecture seule pour le widget du bureau de macOS, qui est isolé
            # (bac à sable) et ne peut pas recevoir le jeton. Rien d'identifiant, aucune action possible.
            if path not in ("/", "/index.html", "/api/ping", "/api/hello", "/api/widget", "/widgets/index.json") and path not in STATIC and not self._token_ok():
                return
            if path in ("/", "/index.html"):
                pace.wake()
                self._send(200, (web / "index.html").read_bytes(), "text/html; charset=utf-8")
            elif path == "/widgets/index.json":
                self._send(200, widgets_index, "application/json; charset=utf-8")
            elif path in STATIC:
                self._send(200, (web / path.lstrip("/")).read_bytes(), STATIC[path])
            elif path == "/api/ping":
                self._json({"ok": True, "version": VERSION, "assets": assets_version()})
            elif path == "/api/hello":
                # L'app prouve que ce serveur est bien le sien SANS lui envoyer le jeton :
                # elle envoie un nombre au hasard, le serveur répond HMAC-SHA256(jeton, nombre).
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                n = (q.get("n") or [""])[0]
                if not re.fullmatch(r"[0-9a-f]{32,64}", n):
                    return self._json({"ok": False}, 400)
                self._json({"proof": hmac.new(token.encode(), n.encode(), hashlib.sha256).hexdigest()})
            elif path == "/api/widget":
                j = hub.snap or {}

                def g(*keys):
                    v = j
                    for k in keys:
                        v = v.get(k) if isinstance(v, dict) else None
                    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None
                self._json({"cpu_temp": g("temp", "cpu"), "gpu_temp": g("temp", "gpu"), "cpu": g("cpu", "usage"),
                            "mem_pressure": g("mem", "pressure_pct"), "mem_level": g("mem", "pressure_level"),
                            "mem_used": g("mem", "used"), "mem_total": g("mem", "total"),
                            "disk_free": g("disk", "free"), "disk_total": g("disk", "total"),
                            "power": g("power", "sys"), "battery": g("power", "battery_pct"),
                            "alerts": len(j.get("alerts") or []), "ts": g("ts")})
            elif path == "/api/now":
                self._send(200, hub.latest.encode())
            elif path == "/api/history":
                with hub.lock:
                    body = "[" + ",".join([*list(hub.history)[:-1], hub.latest] if hub.snap else []) + "]"
                self._send(200, body.encode())
            elif path == "/api/apps":
                try:
                    self._json(actions.apps_and_procs())
                except Exception as e:  # noqa: BLE001
                    self._json({"error": str(e)}, 500)
            elif path == "/api/uninstall/apps":
                self._json(ctx["uninstaller"].list_apps())
            elif path == "/api/uninstall/inspect":
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                self._json(ctx["uninstaller"].inspect((q.get("id") or [""])[0]))
            elif path == "/api/history/series":
                h = ctx.get("history")
                if not h:
                    return self._json({"error": "historique indisponible"}, 503)
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                try:
                    days = float((q.get("days") or ["7"])[0])
                except ValueError:
                    days = 7.0
                self._json(h.series(days))
            elif path == "/api/battery":
                h = ctx.get("history")
                latest = ctx["latest"]() or {}
                b = ((latest.get("hw") or {}).get("battery")) or {}
                log = h.battery_log() if h else []
                self._json({"now": b, "log": log,
                            "projection": history.battery_projection(log, b.get("cycles"), b.get("cycles_design"))})
            elif path == "/api/errors":
                me = subprocess.run(["/bin/ps", "-o", "rss=", "-p", str(os.getpid())], capture_output=True, text=True).stdout.strip()
                self._json({"lines": errlog.recent(40), "rss": int(me or 0) * 1024, "cpu_s": time.process_time(),
                            "up_s": time.time() - STARTED})
            elif path == "/api/diag":
                h = ctx.get("history")
                d = dict(diag.summary(30))
                d["outages"] = h.outages(30) if h else []
                d["energy"] = h.energy_top(24) if h else {"samples": 0, "items": []}
                d["energy7"] = h.energy_top(24 * 7) if h else {"samples": 0, "items": []}
                self._json(d)
            elif path == "/api/checkup":
                self._json(ctx["checkup"].status())
            elif path == "/api/report":
                self._json(build_report(ctx))
            elif path == "/api/settings":
                c = ctx["cfg"]
                ram = (((ctx["latest"]() or {}).get("mem")) or {}).get("total")
                th_now = {k: c["thresholds"].get(k) for k in settings.THRESHOLDS}
                th_now["swap_gb"] = checkup.swap_limits(th_now["swap_gb"], ram, c.get("swap_manual"))   # ce qui sert vraiment
                self._json({"values": {"interval_ms": c["interval_ms"], "history_days": c["history_days"],
                                       "log_days": c.get("log_days", 14), "internet_host": c["internet_host"],
                                       "auto_checkup_days": c["auto_checkup_days"],
                                       "auto_clean_days": c.get("auto_clean_days", 0),
                                       "dupes_min_kb": c.get("dupes_min_kb", 1024),
                                       "auto_dupes_days": c.get("auto_dupes_days", 1),
                                       "swap_manual": bool(c.get("swap_manual")), "thresholds": th_now},
                            "choices": settings.CHOICES, "bounds": settings.THRESHOLDS,
                            "swap_auto": checkup.swap_limits([2, 6], ram, False),
                            "app_mode": ctx["app_mode"], "version": VERSION})
            elif path == "/api/boost":
                latest = ctx["latest"]() or {}
                b = ((latest.get("hw") or {}).get("battery")) or {}
                mem = latest.get("mem") or {}
                self._json({"battery": b, "lowpower": actions.lowpower_state(), "charge_limit": actions.charge_limit(),
                            "pressure": mem.get("pressure_pct"), "swap": mem.get("swap_used"),
                            "candidates": actions.boost_candidates(), "vm": actions.vm_snapshot(),
                            "watts": (latest.get("power") or {}).get("sys")})
            elif path == "/api/startup":
                self._json(actions.startup_items())
            elif path == "/api/appmem":
                h = ctx.get("history")
                self._json({"day": h.app_mem_top(24) if h else {"samples": 0, "items": []},
                            "week": h.app_mem_top(24 * 7) if h else {"samples": 0, "items": []},
                            "writes": h.writes(30) if h else []})
            elif path == "/api/folder":
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                self._json(actions.folder_children((q.get("path") or [""])[0]))
            elif path == "/api/sleep":
                self._json({"blockers": diag.sleep_blockers(), "report": diag.sleep_report(7)})
            elif path == "/api/netapps":
                self._json(actions.net_by_app())
            elif path == "/api/tabs":
                self._json(actions.browser_tabs())
            elif path == "/api/vm":
                self._json(actions.vm_snapshot())
            elif path == "/api/growth":
                self._json(ctx["folders"].report())
            elif path == "/api/system-space":
                self._json(care.system_space(ctx["folders"]))
            elif path == "/api/ram-waste":
                latest = ctx["latest"]() or {}
                warn = checkup.swap_limits(ctx["cfg"]["thresholds"]["swap_gb"], (latest.get("mem") or {}).get("total"),
                                           ctx["cfg"].get("swap_manual"))[0]
                self._json(care.ram_waste(latest, ((latest.get("inv") or {}).get("growing")) or [], warn))
            elif path == "/api/self":
                self._json(care.self_cost(ctx["log_dir"] or HERE / "logs", pace.state()))
            elif path == "/api/updates":
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                self._json(extras.app_updates(force=(q.get("force") or ["0"])[0] == "1"))
            elif path == "/api/leftovers":
                self._json(ctx["leftovers"].scan())
            elif path == "/api/protection":
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                self._json(extras.protection(force=(q.get("force") or ["0"])[0] == "1"))
            elif path == "/api/connections":
                self._json(extras.connections())
            elif path == "/api/icloud":
                self._json(extras.icloud_state())
            elif path == "/api/scan":
                self._json(scanner.status())
            elif path == "/stream":
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Connection", "keep-alive")
                self.end_headers()
                q = hub.subscribe()
                try:
                    while True:
                        try:
                            data = q.get(timeout=15)
                            self.wfile.write(f"data: {data}\n\n".encode())
                        except queue.Empty:
                            self.wfile.write(b": ping\n\n")
                        self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError, OSError):
                    pass
                finally:
                    hub.unsubscribe(q)
            else:
                self._send(404, b"introuvable", "text/plain")

        # ---------------- POST : actions (jeton obligatoire)
        def do_POST(self):  # noqa: N802
            def log_act(what, detail, ok):
                h = ctx.get("history")
                if h:
                    h.log_action(what, str(detail), bool(ok))

            if not self._host_ok():
                return
            origin = self.headers.get("Origin")
            if origin is not None and origin not in allowed_origins:
                return self._send(403, b"Origine refusee", "text/plain")
            # Actions : jeton obligatoirement dans l'en-tête (jamais dans l'adresse).
            sent = self.headers.get("X-Auspex-Token", "").encode("utf-8", "replace")
            if not secrets.compare_digest(sent, token.encode()):
                return self._send(403, b"Jeton invalide", "text/plain")
            try:
                n = min(int(self.headers.get("Content-Length") or 0), 64 * 1024)
                raw = self.rfile.read(n) if n else b""
                body = json.loads(raw or b"{}")
                if not isinstance(body, dict):
                    raise ValueError
            except Exception:  # noqa: BLE001
                return self._json({"ok": False, "msg": "Requête illisible"}, 400)
            path = self.path.split("?")[0]
            guard = ctx.get("guard")
            if guard and path in authz.SENSITIVE and not guard.allow(path, raw, self.headers.get("X-Auspex-Action", "")):
                return self._send(403, b"Action non confirmee", "text/plain")

            if path == "/api/scan":
                started = scanner.start()
                return self._json({"ok": True, "started": started})

            if path == "/api/trash":
                ids = [str(i) for i in (body.get("ids") or [])][:500]
                targets, refused = [], []
                for iid in ids:
                    p = scanner.resolve(iid, need_trashable=True)
                    (targets.append((iid, p)) if p else refused.append(iid))
                before = shutil.disk_usage(DiskReader.data_volume()).free
                ok_flags = actions.trash_paths([p for _, p in targets])
                done = [iid for (iid, _), ok in zip(targets, ok_flags) if ok]
                failed = [iid for (iid, _), ok in zip(targets, ok_flags) if not ok] + refused
                scanner.forget(done)
                if disk_reader:
                    disk_reader.wake.set()
                after = shutil.disk_usage(DiskReader.data_volume()).free
                log_act("Nettoyage du stockage", f"{len(done)} élément(s) à la Corbeille, {len(failed)} refusé(s)", bool(done))
                return self._json({"ok": bool(done), "done": done, "failed": failed,
                                   "free_delta": after - before})

            if path == "/api/boost":
                if body.get("confirm") != "FLUIDE" or not isinstance(body.get("pids"), list):
                    return self._json({"ok": False, "msg": "Confirmation manquante"}, 400)
                try:
                    pids = [int(x) for x in body["pids"]][:20]
                except (TypeError, ValueError):
                    return self._json({"ok": False, "msg": "pid invalide"}, 400)
                pressure = lambda: ((ctx["latest"]() or {}).get("mem") or {}).get("pressure_pct")  # noqa: E731
                r = actions.boost(pids, bool(body.get("purge")), pressure)
                if r.get("ok"):
                    log_act("Batterie et fluidité", f"{len(r['closed'])} appli(s) fermée(s), "
                            f"{max(0, r['freed']) / 1024 ** 3:.1f} Go de mémoire libre en plus".replace(".", ","), True)
                return self._json(r)

            if path == "/api/lowpower":
                r = actions.set_lowpower(str(body.get("scope", "")), bool(body.get("on")))
                log_act("Économie d'énergie", r["msg"], r["ok"])
                return self._json(r)

            if path == "/api/settings":
                if body.get("reset") is True:
                    settings.reset()
                    saved = {}
                else:
                    saved = settings.save(body.get("values") or {})
                restart = bool(body.get("restart")) and ctx["app_mode"]
                self._json({"ok": True, "saved": saved, "restarting": restart})
                if restart:
                    # l'app relance aussitôt le serveur (même jeton) : les nouveaux réglages s'appliquent
                    threading.Timer(0.4, lambda: os.kill(os.getpid(), signal.SIGTERM)).start()
                return None

            if path == "/api/checkup/start":
                return self._json({"ok": True, "started": ctx["checkup"].start()})

            if path == "/api/history/export":
                h = ctx.get("history")
                if not h:
                    return self._json({"ok": False, "msg": "Historique indisponible."})
                try:
                    days = max(1.0, min(30.0, float(body.get("days", 30))))
                except (TypeError, ValueError):
                    days = 30.0
                dest = Path.home() / "Downloads" / f"Auspex-historique-{datetime.now():%Y-%m-%d-%H%M}.csv"
                dest.write_text(h.export_csv(days), encoding="utf-8")
                dest.chmod(0o600)
                subprocess.run(["/usr/bin/open", "-R", str(dest)], timeout=10)
                return self._json({"ok": True, "msg": f"Exporté dans Téléchargements : {dest.name}"})

            if path == "/api/diag/reveal":
                try:
                    ok = diag.reveal_report(float(body.get("ts")))
                except (TypeError, ValueError):
                    ok = False
                return self._json({"ok": ok})

            if path == "/api/empty-trash":
                if body.get("confirm") != "VIDER":
                    return self._json({"ok": False, "msg": "Confirmation manquante"}, 400)
                before = shutil.disk_usage(DiskReader.data_volume()).free
                ok, msg = actions.empty_trash()
                # APFS rend la place en différé : on attend que l'espace libre se stabilise (10 s au plus).
                after, prev = before, None
                for _ in range(10 if ok else 0):
                    time.sleep(1)
                    prev, after = after, shutil.disk_usage(DiskReader.data_volume()).free
                    if after > before and after - prev < 1e6:
                        break
                log_act("Corbeille vidée", f"{max(0, after - before) / 1e9:.2f} Go récupérés", ok)
                if disk_reader:
                    disk_reader.wake.set()
                return self._json({"ok": ok, "msg": msg, "free_delta": after - before, "before": before, "after": after})

            if path == "/api/reveal":
                p = scanner.resolve(str(body.get("id")), need_trashable=False)
                if not p:
                    return self._json({"ok": False, "msg": "Élément introuvable"}, 404)
                actions.reveal(p)
                return self._json({"ok": True})

            if path == "/api/folder/reveal":
                return self._json({"ok": actions.reveal_folder_item(str(body.get("path") or ""))})
            if path == "/api/tabs/close":
                try:
                    ok, msg = actions.close_tab(str(body.get("browser")), int(body.get("w")), int(body.get("t")), str(body.get("url") or ""))
                except (TypeError, ValueError):
                    return self._json({"ok": False, "msg": "demande invalide"}, 400)
                log_act("Fermeture d'onglet", f"{body.get('browser')} : {str(body.get('title') or '')[:80]}", ok)
                return self._json({"ok": ok, "msg": msg})
            if path == "/api/startup/toggle":
                ok, msg = actions.toggle_agent(str(body.get("label") or ""), bool(body.get("enable")))
                log_act("Réactivation au démarrage" if body.get("enable") else "Désactivation au démarrage", msg, ok)
                return self._json({"ok": ok, "msg": msg})
            if path == "/api/quit-app":
                try:
                    pid = int(body.get("pid"))
                except (TypeError, ValueError):
                    return self._json({"ok": False, "msg": "pid invalide"}, 400)
                ok, msg = actions.quit_app(pid, bool(body.get("force")))
                log_act("Fermeture forcée d'appli" if body.get("force") else "Fermeture d'appli", msg, ok)
                return self._json({"ok": ok, "msg": msg})

            if path == "/api/growth/measure":
                threading.Thread(target=care_measure, args=(ctx,), daemon=True).start()
                return self._json({"ok": True})

            if path == "/api/restart":
                if body.get("confirm") != "REDEMARRER":
                    return self._json({"ok": False, "msg": "Confirmation manquante"}, 400)
                ok, msg = care.restart_mac()
                log_act("Redémarrage du Mac", msg, ok)
                return self._json({"ok": ok, "msg": msg})

            if path == "/api/leftovers/trash":
                if not isinstance(body.get("ids"), list):
                    return self._json({"ok": False, "msg": "Sélection manquante"}, 400)
                r = ctx["leftovers"].trash([str(i) for i in body["ids"]][:300])
                log_act("Restes d'applis supprimées", f"{len(r['done'])} élément(s) à la Corbeille", r["ok"])
                return self._json(r)

            if path == "/api/icloud/evict":
                r = extras.icloud_evict(str(body.get("path") or ""))
                log_act("iCloud : place libérée", r.get("msg", ""), r.get("ok"))
                return self._json(r)

            if path == "/api/updates/open":
                return self._json({"ok": extras.open_app(str(body.get("bid") or ""))})

            if path == "/api/uninstall":
                if body.get("confirm") != "CORBEILLE" or not isinstance(body.get("ids"), list):
                    return self._json({"ok": False, "msg": "Confirmation manquante"}, 400)
                r = ctx["uninstaller"].remove(str(body.get("app", "")), [str(i) for i in body["ids"]][:200])
                log_act("Désinstallation", r.get("msg", ""), r.get("ok"))
                return self._json(r)

            if path == "/api/tool":
                tid = str(body.get("id", ""))
                if body.get("confirm") != tid:
                    return self._json({"ok": False, "msg": "Confirmation manquante"}, 400)
                r = actions.run_tool(tid)
                log_act(f"Outil : {tid}", r.get("msg", ""), r.get("ok"))
                return self._json(r)

            if path == "/api/purge":
                if body.get("confirm") != "PURGE":
                    return self._json({"ok": False, "msg": "Confirmation manquante"}, 400)
                r = actions.purge()
                log_act("Purge du cache disque", r.get("msg") or ("fait" if r.get("ok") else "échec"), r.get("ok"))
                return self._json(r)

            if path == "/api/speedtest":
                return self._json(speedtest(ctx["cfg"]["speedtest_url"]))

            if path == "/api/open-settings":
                pane = {"storage": "x-apple.systempreferences:com.apple.settings.Storage",
                        "network": "x-apple.systempreferences:com.apple.Network-Settings.extension",
                        "battery": "x-apple.systempreferences:com.apple.Battery-Settings.extension",
                        "firewall": "x-apple.systempreferences:com.apple.Network-Settings.extension?Firewall",
                        "timemachine": "x-apple.systempreferences:com.apple.Time-Machine-Settings.extension",
                        "update": "x-apple.systempreferences:com.apple.Software-Update-Settings.extension",
                        "fulldisk": "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_AllFiles",
                        "appstore": "macappstore://showUpdatesPage",
                        "monitor": None}.get(str(body.get("pane")))
                if body.get("pane") == "loginitems":
                    subprocess.run(["/usr/bin/open", "x-apple.systempreferences:com.apple.LoginItems-Settings.extension"], timeout=10)
                    return self._json({"ok": True})
                if body.get("pane") == "photos":
                    subprocess.run(["/usr/bin/open", "-b", "com.apple.Photos"], timeout=10)
                    return self._json({"ok": True})
                if body.get("pane") == "diskutil":
                    subprocess.run(["/usr/bin/open", "-b", "com.apple.DiskUtility"], timeout=10)
                    return self._json({"ok": True})
                if body.get("pane") == "logs":
                    ld = ctx.get("log_dir")
                    if not ld:
                        return self._json({"ok": False, "msg": "Journal désactivé (lancer avec --log)."})
                    today = ld / f"auspex_{datetime.now():%Y-%m-%d}.csv"
                    subprocess.run(["/usr/bin/open", "-R", str(today if today.exists() else ld)], timeout=10)
                    return self._json({"ok": True})
                if body.get("pane") == "monitor":
                    subprocess.run(["/usr/bin/open", "-b", "com.apple.ActivityMonitor"], timeout=10)
                elif pane:
                    subprocess.run(["/usr/bin/open", pane], timeout=10)
                else:
                    return self._json({"ok": False}, 400)
                return self._json({"ok": True})

            if path == "/api/shutdown":
                self._json({"ok": True})
                threading.Timer(0.3, lambda: os.kill(os.getpid(), signal.SIGTERM)).start()
                return None

            return self._send(404, b"introuvable", "text/plain")

    return H


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        # Le navigateur coupe souvent ses connexions inactives : ce n'est pas une erreur.
        if isinstance(sys.exc_info()[1], (ConnectionResetError, BrokenPipeError)):
            return
        super().handle_error(request, client_address)


PIDFILE = [HERE / "logs" / "auspex.pid"]


def _cleanup(*_):
    try:
        flush_csv(LOG_DIR[0])
    except Exception:  # noqa: BLE001
        pass
    try:
        pf = PIDFILE[0]
        if pf.read_text().strip() == str(os.getpid()):
            pf.unlink()
    except OSError:
        pass
    for p in list(CHILDREN):
        try:
            p.terminate()
        except Exception:  # noqa: BLE001
            pass


def main():
    os.umask(0o077)   # journaux et fichiers créés : lisibles par toi seul
    cfg = load_config()
    settings.migrate()
    settings.apply(cfg)
    history.KEEP_DAYS = cfg["history_days"]
    ap = argparse.ArgumentParser(description="Auspex : tableau de bord temps réel pour Mac Apple Silicon")
    ap.add_argument("--demo", action="store_true", help="données simulées")
    ap.add_argument("--port", type=int, default=cfg["port"])
    ap.add_argument("--interval", type=int, default=cfg["interval_ms"], help="période en ms (défaut 1000)")
    ap.add_argument("--log", metavar="DOSSIER", help="enregistre un CSV par jour dans ce dossier")
    ap.add_argument("--no-browser", action="store_true", help="ne pas ouvrir le navigateur")
    ap.add_argument("--detach", action="store_true", help="tourne en arrière-plan, détaché du lanceur")
    args = ap.parse_args()
    if args.detach:
        # Double fork + nouvelle session : le serveur survit à la fermeture d'Auspex.app / du Terminal.
        if os.fork() > 0:
            os._exit(0)
        os.setsid()
        if os.fork() > 0:
            os._exit(0)
        signal.signal(signal.SIGHUP, signal.SIG_IGN)
    cfg["interval_ms"] = max(250, args.interval)

    st, hub = State(), Hub()
    disk_reader = None
    if args.demo:
        DemoReader(st, cfg["interval_ms"]).start()
    else:
        MacmonReader(st, cfg["interval_ms"]).start()
        disk_reader = DiskReader(st)
        disk_reader.start()
        NetReader(st, cfg["internet_host"], cfg["internet_port"]).start()
        hw.HwReader(st).start()
        inv_reader = inventory.InventoryReader(st, actions.apps_and_procs)
        inv_reader.start()

    log_dir = None
    if args.log:
        log_dir = Path(args.log).expanduser()
        if not log_dir.is_absolute():
            log_dir = HERE / log_dir
        log_dir.mkdir(parents=True, exist_ok=True)
        for f in log_dir.glob("sysmon_????-??-??.csv"):   # journaux d'avant le changement de nom
            try:
                f.rename(f.with_name("auspex_" + f.name[len("sysmon_"):]))
            except OSError:
                pass
    LOG_DIR[0] = log_dir
    hist = None
    errlog.setup(log_dir or HERE / "logs")
    if not args.demo:
        hd = log_dir or HERE / "logs"
        hd.mkdir(parents=True, exist_ok=True)
        hist = history.History(hd / "history.db")
        inv_reader.on_sample = hist.feed_apps
    threading.Thread(target=aggregator, args=(st, hub, cfg, log_dir, hist), daemon=True).start()

    # Lancé par l'app : jeton et clé de signature arrivent par l'entrée standard (rien de visible avec « ps »).
    app_mode = os.environ.get("AUSPEX_APP") == "1"
    guard = None
    if app_mode:
        env_tok, key = sys.stdin.readline().strip(), sys.stdin.readline().strip()
        if not re.fullmatch(r"[0-9a-f]{64}", key):
            sys.exit("Clé de signature absente : ouvre Auspex depuis son icône.")
        guard = authz.Guard(key)
    else:
        env_tok = os.environ.get("AUSPEX_TOKEN", "")
    token = env_tok if re.fullmatch(r"[A-Za-z0-9_-]{32,128}", env_tok) else secrets.token_urlsafe(32)
    hw.IPHONE_BIN = find_bin("iphoneinfo")
    ctx = {"token": token, "guard": guard, "app_mode": app_mode, "port": args.port, "cfg": cfg, "log_dir": log_dir, "leftovers": extras.Leftovers(),
           "scanner": actions.Scanner(), "uninstaller": uninstall.Uninstaller(), "disk_reader": disk_reader,
           "history": hist,
           "latest": lambda: hub.snap}
    dupes.configure(cfg.get("dupes_min_kb", 1024) * 1024, (log_dir or HERE / "logs") / "dupes-cache.json")
    ctx["folders"] = care.FolderWatch((log_dir or HERE / "logs") / "folders.json")
    ctx["cfg"]["_growth"] = ctx["folders"].report().get("alerts") or []
    if not args.demo:
        threading.Thread(target=auto_checkup, args=(ctx,), daemon=True).start()
        threading.Thread(target=care_loop, args=(ctx,), daemon=True).start()
        threading.Thread(target=dupes_loop, args=(ctx,), daemon=True).start()
    ctx["checkup"] = checkup.Checkup(ctx, (log_dir or HERE / "logs") / "checkup.json" if not args.demo else None)
    url = f"http://127.0.0.1:{args.port}"
    url_tok = f"{url}/#t={token}"
    try:
        srv = Server(("127.0.0.1", args.port), make_handler(hub, ctx))
    except OSError as e:
        if e.errno == 48:  # port déjà pris : Auspex tourne sans doute déjà
            print(f"Auspex tourne déjà (port {args.port} occupé) : ouverture de {url}", flush=True)
            if not args.no_browser:
                webbrowser.open(url)
            _cleanup()
            os._exit(0)
        raise
    PIDFILE[0] = (log_dir or HERE / "logs") / "auspex.pid"
    pidfile = PIDFILE[0]
    try:
        pidfile.parent.mkdir(exist_ok=True)
        pidfile.write_text(str(os.getpid()))
    except OSError:
        pass
    atexit.register(_cleanup)

    def stop(signum, _frame):
        print(f"Arrêt demandé (signal {signum}).", flush=True)
        _cleanup()
        os._exit(0)
    signal.signal(signal.SIGTERM, stop)

    print(f"Auspex {VERSION} : {url}  — Ctrl+C pour arrêter", flush=True)
    if log_dir:
        print(f"Journal CSV : {log_dir}", flush=True)
    if not args.no_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url_tok)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt.")
        _cleanup()


if __name__ == "__main__":
    main()
