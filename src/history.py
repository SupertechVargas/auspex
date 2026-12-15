"""
Auspex — mémoire longue : une ligne par minute pendant 30 jours, plus les événements.

Base SQLite (bibliothèque standard) dans le dossier des journaux, lisible par toi seul.
  minute   : moyennes (et maximum de température CPU) de chaque minute
  battery  : un relevé de santé par jour, conservé sans limite (pour suivre l'usure)
  outage   : coupures réseau horodatées (Wi-Fi, box, Internet)
  energy   : toutes les 2 minutes, les processus qui consomment le plus (« top -o power »)
  action   : ce qu'Auspex a fait (Corbeille, outils, désinstallations) pour le rapport
"""
from __future__ import annotations

import sqlite3
import subprocess
import threading
import time
from datetime import date, datetime
from pathlib import Path

KEEP_DAYS = 30   # remplacé au démarrage par le réglage « Conserver l'historique »
OUTAGE_MIN_S = 5        # au moins 3 tests ratés de suite (un toutes les 2 s)

COLS = ["cpu_t", "cpu_t_max", "gpu_t", "ssd_t", "cpu_pct", "gpu_pct", "ram_gb", "swap_gb", "pressure",
        "disk_free_gb", "sys_w", "chip_w", "dc_in_w", "batt_pct", "inet_ms", "inet_loss", "gw_ms"]

SCHEMA = f"""
CREATE TABLE IF NOT EXISTS minute (ts INTEGER PRIMARY KEY, {", ".join(c + " REAL" for c in COLS)}, plugged INTEGER);
CREATE TABLE IF NOT EXISTS battery (day TEXT PRIMARY KEY, health_pct REAL, full_mah INTEGER, design_mah INTEGER, cycles INTEGER);
CREATE TABLE IF NOT EXISTS outage (id INTEGER PRIMARY KEY, start REAL, end REAL, kind TEXT);
CREATE TABLE IF NOT EXISTS energy (ts INTEGER, name TEXT, power REAL, cpu REAL);
CREATE INDEX IF NOT EXISTS energy_ts ON energy(ts);
CREATE TABLE IF NOT EXISTS action (ts REAL, what TEXT, detail TEXT, ok INTEGER);
CREATE TABLE IF NOT EXISTS appmem (ts INTEGER, name TEXT, rss REAL);
CREATE INDEX IF NOT EXISTS appmem_ts ON appmem(ts);
CREATE TABLE IF NOT EXISTS writes (day TEXT PRIMARY KEY, ssd REAL, swap REAL);
"""


def _g(d, *keys):
    for k in keys:
        if not isinstance(d, dict):
            return None
        d = d.get(k)
    return d


class History:
    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        self.db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript(SCHEMA)
        try:
            path.chmod(0o600)
        except OSError:
            pass
        self.bucket: list[dict] = []
        self.bucket_min: int | None = None
        self.net_state = "ok"
        self.net_since = time.time()
        self.net_bad_since: float | None = None
        self.net_bad_kind = None
        self.open_outage: int | None = None
        self.last_batt_day = None
        self.last_prune = 0.0
        self.last_apps = 0.0
        self.io_prev: dict | None = None
        threading.Thread(target=self._energy_loop, daemon=True).start()

    # ------------------------------------------------------------------ écriture
    def feed(self, s: dict):
        """Appelé à chaque mesure (1 fois/s)."""
        try:
            self._minute(s)
            self._outage(s)
            self._battery(s)
            if time.time() - self.last_prune > 3600:
                self.prune()
        except Exception as e:  # noqa: BLE001 — l'historique ne doit jamais casser le direct
            print(f"[historique] {e}")

    def _minute(self, s: dict):
        m = int(s["ts"] // 60)
        if self.bucket_min is not None and m != self.bucket_min and self.bucket:
            self._flush(self.bucket_min * 60, self.bucket)
            self.bucket = []
        self.bucket_min = m
        g = 1024 ** 3
        mem, pw, net = s.get("mem") or {}, s.get("power") or {}, s.get("net") or {}
        bat = _g(s, "hw", "battery") or {}
        self.bucket.append({
            "cpu_t": _g(s, "temp", "cpu"), "gpu_t": _g(s, "temp", "gpu"), "ssd_t": _g(s, "temp", "ssd"),
            "cpu_pct": None if _g(s, "cpu", "usage") is None else s["cpu"]["usage"] * 100,
            "gpu_pct": None if _g(s, "gpu", "usage") is None else s["gpu"]["usage"] * 100,
            "ram_gb": None if mem.get("used") is None else mem["used"] / g,
            "swap_gb": None if mem.get("swap_used") is None else mem["swap_used"] / g,
            "pressure": mem.get("pressure_pct"),
            "disk_free_gb": None if _g(s, "disk", "free") is None else s["disk"]["free"] / 1e9,
            "sys_w": pw.get("sys"), "chip_w": pw.get("chip"), "dc_in_w": pw.get("dc_in"),
            "batt_pct": bat.get("pct", pw.get("battery_pct")),
            "inet_ms": _g(net, "inet", "ms"), "inet_loss": _g(net, "inet", "loss_pct"), "gw_ms": _g(net, "gw", "ms"),
            "plugged": bat.get("plugged", pw.get("plugged")),
        })

    def _flush(self, ts: int, rows: list[dict]):
        out = {}
        for c in COLS:
            if c == "cpu_t_max":
                vals = [r["cpu_t"] for r in rows if r.get("cpu_t") is not None]
                out[c] = max(vals) if vals else None
                continue
            vals = [r[c] for r in rows if r.get(c) is not None]
            out[c] = sum(vals) / len(vals) if vals else None
        plugged = [r["plugged"] for r in rows if r.get("plugged") is not None]
        with self.lock:
            self.db.execute(f"INSERT OR REPLACE INTO minute (ts, {', '.join(COLS)}, plugged) VALUES "
                            f"(?, {', '.join('?' * len(COLS))}, ?)",
                            [ts] + [out[c] for c in COLS] + [int(any(plugged)) if plugged else None])

    def _outage(self, s: dict):
        """Wi-Fi coupé (pas de passerelle), box injoignable, ou Internet injoignable (box OK)."""
        net = s.get("net") or {}
        if not net:
            return
        now = s["ts"]
        if not net.get("gateway"):
            kind = "wifi"
        elif _g(net, "gw", "ms") is None:
            kind = "box"
        elif _g(net, "inet", "ms") is None:
            kind = "internet"
        else:
            kind = None
        if kind:
            if self.net_bad_since is None:
                self.net_bad_since, self.net_bad_kind = now, kind
            elif self.open_outage is not None and kind == "wifi" and self.net_bad_kind != "wifi":
                # la passerelle n'est relue que toutes les 30 s : une coupure « box » peut se révéler Wi-Fi
                self.net_bad_kind = "wifi"
                with self.lock:
                    self.db.execute("UPDATE outage SET kind='wifi' WHERE id=?", (self.open_outage,))
            elif self.open_outage is None and now - self.net_bad_since >= OUTAGE_MIN_S:
                with self.lock:
                    cur = self.db.execute("INSERT INTO outage (start, end, kind) VALUES (?, NULL, ?)",
                                          (self.net_bad_since, self.net_bad_kind))
                    self.open_outage = cur.lastrowid
        else:
            if self.open_outage is not None:
                with self.lock:
                    self.db.execute("UPDATE outage SET end=? WHERE id=?", (now, self.open_outage))
                self.open_outage = None
            self.net_bad_since = None

    def _battery(self, s: dict):
        bat = _g(s, "hw", "battery") or {}
        day = date.today().isoformat()
        if day == self.last_batt_day or not bat.get("full_mah"):
            return
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO battery VALUES (?,?,?,?,?)",
                            (day, bat.get("health_pct"), bat.get("full_mah"), bat.get("design_mah"), bat.get("cycles")))
        self.last_batt_day = day

    def _energy_loop(self):
        """Toutes les 2 min : les processus les plus gourmands en énergie (colonne POWER de top, sans droits)."""
        while True:
            time.sleep(120)
            try:
                out = subprocess.run(["/usr/bin/top", "-l", "2", "-s", "1", "-o", "power", "-n", "12",
                                      "-stats", "pid,power,cpu,command"],
                                     capture_output=True, text=True, timeout=20).stdout
                block = out.split("PID")[-1].splitlines()[1:]   # 2e échantillon : valeurs sur 1 s
                rows = []
                for ln in block:
                    parts = ln.split(None, 3)
                    if len(parts) < 4:
                        continue
                    try:
                        pw, cpu = float(parts[1]), float(parts[2])
                    except ValueError:
                        continue
                    name = parts[3].strip()
                    if name in ("top",) or pw < 0.5:
                        continue
                    rows.append((int(time.time()), name[:60], pw, cpu))
                if rows:
                    with self.lock:
                        self.db.executemany("INSERT INTO energy VALUES (?,?,?,?)", rows)
            except Exception as e:  # noqa: BLE001
                print(f"[énergie] {e}")

    def feed_apps(self, apps: list[dict], disk_io: dict | None, vm: dict):
        """Toutes les minutes (fil de l'inventaire) : mémoire des applis (gardée toutes les 5 min) et écritures du jour."""
        now = time.time()
        if now - self.last_apps >= 290:
            rows = [(int(now), a["name"][:60], a["rss"]) for a in apps[:15] if a.get("rss")]
            with self.lock:
                self.db.executemany("INSERT INTO appmem VALUES (?,?,?)", rows)
            self.last_apps = now
        cur = {"ssd": (disk_io or {}).get("written"), "swap": vm.get("swapout")}
        if self.io_prev is not None:
            d = {}
            for k, v in cur.items():
                p = self.io_prev.get(k)
                d[k] = 0 if v is None or p is None else (v - p if v >= p else v)   # compteur remis à zéro au redémarrage
            if d["ssd"] or d["swap"]:
                day = date.today().isoformat()
                with self.lock:
                    self.db.execute("INSERT INTO writes VALUES (?,?,?) ON CONFLICT(day) DO UPDATE SET "
                                    "ssd = ssd + excluded.ssd, swap = swap + excluded.swap", (day, d["ssd"], d["swap"]))
        self.io_prev = cur

    def app_mem_top(self, hours: float = 24, n: int = 8) -> dict:
        t0 = time.time() - hours * 3600
        with self.lock:
            samples = self.db.execute("SELECT COUNT(DISTINCT ts) FROM appmem WHERE ts >= ?", (t0,)).fetchone()[0]
            rows = self.db.execute("SELECT name, SUM(rss), MAX(rss), COUNT(*) FROM appmem WHERE ts >= ? "
                                   "GROUP BY name ORDER BY SUM(rss) DESC LIMIT ?", (t0, n)).fetchall()
        return {"samples": samples, "hours": hours,
                "items": [{"name": a, "avg": b / max(1, samples), "max": c, "seen_pct": round(100 * d / max(1, samples))}
                          for a, b, c, d in rows]}

    def writes(self, days: int = 30) -> list[dict]:
        with self.lock:
            rows = self.db.execute("SELECT day, ssd, swap FROM writes ORDER BY day DESC LIMIT ?", (days,)).fetchall()
        return [{"day": a, "ssd": b, "swap": c} for a, b, c in rows]

    def log_action(self, what: str, detail: str, ok: bool):
        with self.lock:
            self.db.execute("INSERT INTO action VALUES (?,?,?,?)", (time.time(), what, detail[:300], int(ok)))

    def prune(self):
        limit = time.time() - KEEP_DAYS * 86400
        with self.lock:
            self.db.execute("DELETE FROM minute WHERE ts < ?", (limit,))
            self.db.execute("DELETE FROM energy WHERE ts < ?", (limit,))
            self.db.execute("DELETE FROM appmem WHERE ts < ?", (limit,))
            self.db.execute("DELETE FROM writes WHERE day < ?", (date.fromtimestamp(time.time() - 400 * 86400).isoformat(),))
            self.db.execute("DELETE FROM outage WHERE start < ?", (time.time() - 365 * 86400,))
            self.db.execute("DELETE FROM action WHERE ts < ?", (time.time() - 365 * 86400,))
        self.last_prune = time.time()

    # ------------------------------------------------------------------ lecture
    def series(self, days: float, points: int = 360) -> dict:
        """Moyennes par tranche (et maximum pour la température CPU) sur `days` jours."""
        days = max(1 / 24, min(KEEP_DAYS, days))
        t0 = int(time.time() - days * 86400)
        step = max(60, int(days * 86400 / max(10, min(points, 1500))) // 60 * 60)
        agg = ", ".join(f"MAX({c})" if c == "cpu_t_max" else f"AVG({c})" for c in COLS)
        with self.lock:
            rows = self.db.execute(f"SELECT (ts/{step})*{step} AS b, {agg} FROM minute WHERE ts >= ? GROUP BY b ORDER BY b",
                                   (t0,)).fetchall()
            first = self.db.execute("SELECT MIN(ts) FROM minute").fetchone()[0]
        out = {"step": step, "since": first, "ts": [r[0] for r in rows]}
        for i, c in enumerate(COLS):
            out[c] = [None if r[i + 1] is None else round(r[i + 1], 2) for r in rows]
        return out

    def export_csv(self, days: float) -> str:
        t0 = int(time.time() - min(KEEP_DAYS, days) * 86400)
        with self.lock:
            rows = self.db.execute(f"SELECT ts, {', '.join(COLS)}, plugged FROM minute WHERE ts >= ? ORDER BY ts",
                                   (t0,)).fetchall()
        lines = [";".join(["horodatage"] + COLS + ["secteur"])]
        for r in rows:
            vals = [datetime.fromtimestamp(r[0]).isoformat(timespec="minutes")]
            vals += ["" if v is None else (f"{v:.2f}".replace(".", ",") if isinstance(v, float) else str(v)) for v in r[1:]]
            lines.append(";".join(vals))
        return "\n".join(lines) + "\n"

    def outages(self, days: float = 30) -> list[dict]:
        t0 = time.time() - days * 86400
        with self.lock:
            rows = self.db.execute("SELECT start, end, kind FROM outage WHERE start >= ? ORDER BY start DESC LIMIT 200",
                                   (t0,)).fetchall()
        return [{"start": a, "end": b, "kind": k, "seconds": None if b is None else round(b - a)} for a, b, k in rows]

    def energy_top(self, hours: float = 24, n: int = 8) -> dict:
        t0 = time.time() - hours * 3600
        with self.lock:
            samples = self.db.execute("SELECT COUNT(DISTINCT ts) FROM energy WHERE ts >= ?", (t0,)).fetchone()[0]
            rows = self.db.execute("SELECT name, SUM(power), MAX(power), AVG(cpu), COUNT(*) FROM energy WHERE ts >= ? "
                                   "GROUP BY name ORDER BY SUM(power) DESC LIMIT ?", (t0, n)).fetchall()
            total = self.db.execute("SELECT SUM(power) FROM energy WHERE ts >= ?", (t0,)).fetchone()[0] or 0.0
        # moyenne sur TOUS les relevés (un processus absent d'un relevé y comptait pour ~0)
        return {"samples": samples, "hours": hours,
                "items": [{"name": a, "avg_power": round(b / max(1, samples), 2), "max_power": round(c, 1),
                           "avg_cpu": round(d, 1), "seen": e,
                           "share_pct": round(100 * b / total) if total else 0} for a, b, c, d, e in rows]}

    def battery_log(self) -> list[dict]:
        with self.lock:
            rows = self.db.execute("SELECT day, health_pct, full_mah, design_mah, cycles FROM battery ORDER BY day").fetchall()
        return [{"day": a, "health_pct": b, "full_mah": c, "design_mah": d, "cycles": e} for a, b, c, d, e in rows]

    def actions(self, days: float = 30) -> list[dict]:
        with self.lock:
            rows = self.db.execute("SELECT ts, what, detail, ok FROM action WHERE ts >= ? ORDER BY ts DESC LIMIT 100",
                                   (time.time() - days * 86400,)).fetchall()
        return [{"ts": a, "what": b, "detail": c, "ok": bool(d)} for a, b, c, d in rows]

    def temp_stats(self, days: float = 7) -> dict:
        with self.lock:
            r = self.db.execute("SELECT MAX(cpu_t_max), AVG(cpu_t), MAX(swap_gb), MIN(disk_free_gb), AVG(pressure), COUNT(*) "
                                "FROM minute WHERE ts >= ?", (time.time() - days * 86400,)).fetchone()
        return {"cpu_t_max": r[0], "cpu_t_avg": r[1], "swap_max_gb": r[2], "disk_free_min_gb": r[3],
                "pressure_avg": r[4], "minutes": r[5]}


def battery_projection(log: list[dict], cycles_now: int | None, cycles_design: int | None) -> dict:
    """Projection honnête : uniquement à partir de relevés réels espacés d'au moins 14 jours."""
    out = {"days_of_data": 0, "date_80": None, "method": None, "cycles_per_day": None, "date_cycles_design": None}
    pts = [p for p in log if p.get("health_pct")]
    if len(pts) >= 2:
        d0 = date.fromisoformat(pts[0]["day"])
        span = (date.fromisoformat(pts[-1]["day"]) - d0).days
        out["days_of_data"] = span
        if span >= 3 and pts[-1].get("cycles") is not None and pts[0].get("cycles") is not None:
            out["cycles_per_day"] = round((pts[-1]["cycles"] - pts[0]["cycles"]) / span, 2)
            if out["cycles_per_day"] > 0 and cycles_design and cycles_now is not None:
                left = (cycles_design - cycles_now) / out["cycles_per_day"]
                out["date_cycles_design"] = date.fromordinal(date.today().toordinal() + int(left)).isoformat()
        if span >= 14:
            xs = [(date.fromisoformat(p["day"]) - d0).days for p in pts]
            ys = [p["health_pct"] for p in pts]
            n = len(xs)
            mx, my = sum(xs) / n, sum(ys) / n
            den = sum((x - mx) ** 2 for x in xs)
            slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den if den else 0
            if slope < 0 and ys[-1] > 80:
                days_left = (80 - ys[-1]) / slope
                out["date_80"] = date.fromordinal(date.today().toordinal() + int(days_left)).isoformat()
                out["method"] = "tendance mesurée"
    return out
