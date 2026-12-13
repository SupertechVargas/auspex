"""
Auspex — fonctions d'entretien supplémentaires (lecture seule, sauf les actions nommées) :

  - app_updates()      : applis qui ont une mise à jour (flux Sparkle publié par l'éditeur) ;
  - Leftovers          : restes d'applis qui ne sont plus installées, à mettre à la Corbeille ;
  - protection()       : contrôle léger anti-logiciels malveillants (XProtect, éléments lancés
                         automatiquement mal signés, extensions de navigateur) ;
  - connections()      : à quels serveurs parle chaque appli (connexions TCP établies) ;
  - icloud_state() / icloud_evict() : place prise sur le Mac par iCloud Drive, et la libérer
                         (le fichier reste dans iCloud, macOS le retélécharge à l'ouverture).

Rien n'envoie de donnée personnelle : les seules requêtes réseau sont celles vers les flux de mise à
jour publiés par les éditeurs des applis installées (comme le fait l'appli elle-même).
"""
from __future__ import annotations

import concurrent.futures
import json
import os
import plistlib
import re
import socket
import stat
import subprocess
import threading
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

import actions

HOME = Path.home()
SF_DATALESS = 0x40000000


def _run(cmd: list[str], timeout: float = 15) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout
    except Exception:  # noqa: BLE001
        return ""


def _plist(p: Path) -> dict:
    try:
        with p.open("rb") as fh:
            d = plistlib.load(fh)
        return d if isinstance(d, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


# ------------------------------------------------------------------ applis installées
_apps_cache: tuple[float, list[dict]] = (0.0, [])


def installed_apps(max_age: float = 600) -> list[dict]:
    """Toutes les applis connues de Spotlight (où qu'elles soient), avec identifiant et version."""
    global _apps_cache
    if time.time() - _apps_cache[0] < max_age:
        return _apps_cache[1]
    out, seen = [], set()
    paths = _run(["/usr/bin/mdfind", "kMDItemContentType == 'com.apple.application-bundle'"], 30).splitlines()
    for extra in (Path("/Applications"), HOME / "Applications"):
        try:
            paths += [str(p) for p in extra.glob("*.app")]
        except OSError:
            pass
    for ps in paths:
        p = Path(ps)
        if ps in seen or not ps.endswith(".app"):
            continue
        seen.add(ps)
        info = _plist(p / "Contents/Info.plist")
        bid = info.get("CFBundleIdentifier")
        if not isinstance(bid, str):
            continue
        out.append({"path": p, "bid": bid, "name": info.get("CFBundleDisplayName") or info.get("CFBundleName") or p.stem,
                    "version": str(info.get("CFBundleShortVersionString") or ""), "build": str(info.get("CFBundleVersion") or ""),
                    "feed": info.get("SUFeedURL") if isinstance(info.get("SUFeedURL"), str) else None,
                    "appstore": (p / "Contents/_MASReceipt/receipt").exists()})
    _apps_cache = (time.time(), out)
    return out


# ------------------------------------------------------------------ A. mises à jour des applis
def _vkey(v: str) -> tuple:
    parts = re.findall(r"\d+|[A-Za-z]+", v or "")
    return tuple((0, int(x)) if x.isdigit() else (-1, x.lower()) for x in parts)


def _newer(a: str, b: str) -> bool:
    """a est-il strictement plus récent que b ?"""
    return bool(a) and bool(b) and _vkey(a) > _vkey(b)


SPARKLE = "{http://www.andymatuschak.org/xml-namespaces/sparkle}"


def _feed_latest(url: str) -> tuple[str, str] | None:
    """Dernière version (affichée, technique) annoncée par un flux Sparkle. https seulement, 2 Mo au plus."""
    if not url.startswith("https://"):
        return None
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Auspex (verification de mises a jour)"})
        with urllib.request.urlopen(req, timeout=8) as r:
            raw = r.read(2_000_001)
    except Exception:  # noqa: BLE001
        return None
    if len(raw) > 2_000_000 or b"<!ENTITY" in raw or b"<!DOCTYPE" in raw:
        return None
    try:
        root = ET.fromstring(raw)
    except ET.ParseError:
        return None
    best = None
    for item in root.iter("item"):
        if item.find(SPARKLE + "channel") is not None:      # canal bêta : ignoré
            continue
        enc = item.find("enclosure")
        short = (item.findtext(SPARKLE + "shortVersionString") or (enc.get(SPARKLE + "shortVersionString") if enc is not None else None) or "").strip()
        build = (item.findtext(SPARKLE + "version") or (enc.get(SPARKLE + "version") if enc is not None else None) or "").strip()
        if not (short or build):
            continue
        k = (_vkey(build or short), _vkey(short))
        if best is None or k > best[0]:
            best = (k, short, build)
    return (best[1], best[2]) if best else None


_upd_lock = threading.Lock()
_upd_cache: tuple[float, dict] = (0.0, {})


def app_updates(force: bool = False) -> dict:
    global _upd_cache
    with _upd_lock:
        if not force and time.time() - _upd_cache[0] < 6 * 3600 and _upd_cache[1]:
            return _upd_cache[1]
        apps = [a for a in installed_apps() if not a["bid"].startswith("com.apple.")
                and str(a["path"]).startswith(("/Applications/", str(HOME / "Applications") + "/"))]
        feeds = [a for a in apps if a["feed"]]
        res = {}
        with concurrent.futures.ThreadPoolExecutor(8) as ex:
            for a, r in zip(feeds, ex.map(lambda a: _feed_latest(a["feed"]), feeds)):
                res[a["bid"]] = r
        out = []
        for a in sorted(apps, key=lambda x: x["name"].lower()):
            row = {"name": a["name"], "bid": a["bid"], "installed": a["version"] or a["build"]}
            if a["appstore"]:
                row["source"] = "appstore"
            elif a["feed"]:
                r = res.get(a["bid"])
                if r is None:
                    row["source"] = "unreachable"
                else:
                    short, build = r
                    row["latest"] = short or build
                    row["source"] = "sparkle"
                    # comparaison : numéro technique si les deux l'ont, sinon numéro affiché
                    row["update"] = _newer(build, a["build"]) if build and a["build"] else _newer(short, a["version"])
            else:
                row["source"] = "self"      # l'appli se met à jour elle-même (Chrome, Office…) ou pas du tout
            out.append(row)
        data = {"ts": time.time(), "apps": out, "n_updates": sum(1 for x in out if x.get("update"))}
        _upd_cache = (time.time(), data)
        return data


def open_app(bid: str) -> bool:
    if not any(a["bid"] == bid for a in installed_apps()):
        return False
    return subprocess.run(["/usr/bin/open", "-b", bid], capture_output=True, timeout=15).returncode == 0


# ------------------------------------------------------------------ B. restes d'applis supprimées
BID_RE = re.compile(r"^[A-Za-z0-9-]+(\.[A-Za-z0-9_-]+){2,}$")
LEFT_DIRS = [("Application Support", "", "Données"), ("Caches", "", "Cache"), ("Containers", "", "Conteneur"),
             ("HTTPStorages", "", "Cache réseau"), ("WebKit", "", "Données web"), ("Logs", "", "Journaux"),
             ("Application Scripts", "", "Scripts"), ("Saved Application State", ".savedState", "État des fenêtres"),
             ("Preferences", ".plist", "Réglages"), ("Cookies", ".binarycookies", "Cookies")]
SYSTEM_PREFIXES = ("com.apple.", "apple.", "group.", "systemgroup.", "org.cups.", "com.openssh.")


def _bid_name(bid: str) -> str:
    parts = bid.split(".")
    generic = {"desktop", "app", "mac", "macos", "osx", "helper", "client", "launcher", "electron"}
    name = parts[-1] if parts[-1].lower() not in generic or len(parts) < 3 else parts[-2]
    return name[:1].upper() + name[1:]


class Leftovers:
    def __init__(self):
        self.lock = threading.Lock()
        self.items: dict[str, Path] = {}

    def scan(self) -> dict:
        t0 = time.time()
        bids = {a["bid"].lower() for a in installed_apps(max_age=0)}
        vendors = {".".join(b.split(".")[:2]) for b in bids}
        # agents de démarrage et processus en cours : leurs identifiants sont « vivants » eux aussi
        for d in (HOME / "Library/LaunchAgents", Path("/Library/LaunchAgents"), Path("/Library/LaunchDaemons")):
            try:
                bids |= {p.stem.lower() for p in d.glob("*.plist")}
            except OSError:
                pass
        groups: dict[str, dict] = {}
        with self.lock:
            self.items.clear()
            n = 0
            for sub, suffix, label in LEFT_DIRS:
                base = HOME / "Library" / sub
                try:
                    entries = list(base.iterdir())
                except OSError:
                    continue
                for p in entries:
                    name = p.name
                    if suffix:
                        if not name.endswith(suffix):
                            continue
                        name = name[: -len(suffix)]
                    low = name.lower()
                    if not BID_RE.match(name) or low.startswith(SYSTEM_PREFIXES) or ".com.apple." in low \
                            or re.match(r"^[A-Z0-9]{10}\.", name):          # groupes d'applis signés (TEAMID.…) : on n'y touche pas
                        continue
                    if low in bids or any(b.startswith(low + ".") or low.startswith(b + ".") for b in bids):
                        continue
                    if ".".join(low.split(".")[:2]) in vendors:     # même éditeur qu'une appli installée : prudence
                        continue
                    if not actions.safe_target(p):
                        continue
                    size = actions.tree_size(p, deadline=time.time() + 5) if p.is_dir() else p.lstat().st_size
                    n += 1
                    iid = f"L{n}"
                    self.items[iid] = p
                    g = groups.setdefault(low, {"bid": name, "name": _bid_name(name), "items": [], "size": 0,
                                                "last_used": 0})
                    try:
                        g["last_used"] = max(g["last_used"], p.lstat().st_mtime)
                    except OSError:
                        pass
                    g["items"].append({"id": iid, "where": label, "path": str(p).replace(str(HOME), "~", 1), "size": size})
                    g["size"] += size
        out = sorted(groups.values(), key=lambda g: -g["size"])
        return {"groups": out, "total": sum(g["size"] for g in out), "elapsed": round(time.time() - t0, 1)}

    def trash(self, ids: list[str]) -> dict:
        with self.lock:
            paths = [(i, self.items.get(i)) for i in ids]
        ok_paths = [(i, p) for i, p in paths if p and actions.safe_target(p)]
        flags = actions.trash_paths([p for _, p in ok_paths])
        done = [i for (i, _), f in zip(ok_paths, flags) if f]
        with self.lock:
            for i in done:
                self.items.pop(i, None)
        return {"ok": bool(done), "done": done, "failed": [i for i in ids if i not in done]}


# ------------------------------------------------------------------ D. protection
def _sig(path: str) -> dict:
    """Signature d'un exécutable : signé par qui, valide ou non."""
    if not path or not os.path.exists(path):
        return {"state": "missing"}
    r = subprocess.run(["/usr/bin/codesign", "-dv", "--verbose=2", path], capture_output=True, text=True, timeout=10)
    txt = r.stderr
    if "not signed" in txt or r.returncode != 0:
        return {"state": "unsigned"}
    auth = re.findall(r"^Authority=(.+)$", txt, re.M)
    team = re.search(r"^TeamIdentifier=(.+)$", txt, re.M)
    if "Signature=adhoc" in txt:
        return {"state": "adhoc"}
    v = subprocess.run(["/usr/bin/codesign", "-v", "--strict", path], capture_output=True, text=True, timeout=15)
    return {"state": "ok" if v.returncode == 0 else "invalid", "by": auth[0] if auth else None,
            "team": team.group(1) if team and team.group(1) != "not set" else None}


SHARED = os.path.join("/Users", "Shared") + "/"     # dossier commun à tous les comptes : endroit inhabituel pour un programme


def _launch_items() -> list[dict]:
    out = []
    for scope, d in (("toi", HOME / "Library/LaunchAgents"), ("tous", Path("/Library/LaunchAgents")),
                     ("système", Path("/Library/LaunchDaemons"))):
        try:
            files = sorted(d.glob("*.plist"))
        except OSError:
            continue
        for f in files:
            info = _plist(f)
            prog = info.get("Program") or (info.get("ProgramArguments") or [None])[0]
            if not isinstance(prog, str):
                continue
            s = _sig(prog)
            odd = any(x in prog.replace(str(HOME) + "/.local/bin/", "/") for x in ("/tmp/", "/private/tmp", SHARED, "/.")) or prog.startswith(str(HOME) + "/Library/Application Support/.")
            # programme absent = reste d'une appli supprimée (à nettoyer, pas dangereux)
            level = "warn" if s["state"] == "missing" else "bad" if s["state"] in ("unsigned", "invalid") or odd \
                else "warn" if s["state"] == "adhoc" else "ok"
            out.append({"label": info.get("Label") or f.stem, "scope": scope, "program": prog.replace(str(HOME), "~", 1),
                        "sign": s, "level": level, "odd_place": odd})
    return out


def _chrome_extensions() -> list[dict]:
    out = []
    base = HOME / "Library/Application Support/Google/Chrome"
    try:
        profiles = [p for p in base.iterdir() if (p / "Extensions").is_dir()]
    except OSError:
        return out
    for prof in profiles:
        for ext in (prof / "Extensions").iterdir():
            try:
                ver = sorted(ext.iterdir(), key=lambda p: _vkey(p.name))[-1]
                man = json.loads((ver / "manifest.json").read_text(encoding="utf-8"))
            except Exception:  # noqa: BLE001
                continue
            name = man.get("name") or ext.name
            if name.startswith("__MSG_"):
                key = name[6:-2].lower()
                for loc in (man.get("default_locale") or "en", "fr", "en"):
                    try:
                        msgs = json.loads((ver / "_locales" / loc / "messages.json").read_text(encoding="utf-8"))
                        hit = {k.lower(): v for k, v in msgs.items()}.get(key)
                        if hit:
                            name = hit.get("message") or name
                            break
                    except Exception:  # noqa: BLE001
                        continue
            if ext.name in ("nmmhkkegccagdldgiimedpiccmgmieda", "ghbmnnjooekpmoecnnnilnnbdlolhkhi"):   # composants internes de Chrome
                continue
            out.append({"browser": "Chrome", "name": name, "id": ext.name, "perms": len(man.get("permissions") or []) + len(man.get("host_permissions") or [])})
    return out


def _safari_extensions() -> list[dict]:
    out = []
    txt = _run(["/usr/bin/pluginkit", "-mAv", "-p", "com.apple.Safari.web-extension"], 15)
    for ln in txt.splitlines():
        m = re.match(r"\s*[+\-!=?]?\s*(\S+)\(([^)]*)\)\s+\S+\s+(.+)$", ln)
        if m:
            path = m.group(3).strip()
            name = Path(path).stem if path.endswith(".appex") else m.group(1)
            out.append({"browser": "Safari", "name": name, "id": m.group(1), "perms": None})
    return out


_prot_cache: tuple[float, dict] = (0.0, {})


def protection(force: bool = False) -> dict:
    global _prot_cache
    if not force and time.time() - _prot_cache[0] < 600 and _prot_cache[1]:
        return _prot_cache[1]
    xp = Path("/Library/Apple/System/Library/CoreServices/XProtect.bundle/Contents/Info.plist")
    xinfo = _plist(xp)
    try:
        xdate = xp.stat().st_mtime
    except OSError:
        xdate = None
    items = _launch_items()
    exts = _chrome_extensions() + _safari_extensions()
    data = {"ts": time.time(),
            "xprotect": {"version": xinfo.get("CFBundleShortVersionString"), "updated": xdate},
            "launch": items, "extensions": exts,
            "n_bad": sum(1 for i in items if i["level"] == "bad"), "n_warn": sum(1 for i in items if i["level"] == "warn")}
    _prot_cache = (time.time(), data)
    return data


# ------------------------------------------------------------------ F. connexions par appli
PORTS = {443: "web sécurisé", 80: "web", 5223: "notifications Apple", 993: "courrier", 587: "envoi de courrier",
         22: "SSH", 53: "DNS", 3478: "appel vidéo", 4070: "Spotify", 8443: "web sécurisé"}
DAEMONS = {"rapportd": "Continuité Apple (iPhone ↔ Mac)", "apsd": "Notifications Apple", "cloudd": "iCloud",
           "bird": "iCloud Drive", "nsurlsessiond": "Téléchargements de macOS", "softwareupdated": "Mises à jour de macOS",
           "trustd": "Vérification des certificats", "akd": "Compte Apple", "identityservicesd": "iMessage et FaceTime",
           "mDNSResponder": "Annuaire réseau (DNS)", "claude": "Claude Code", "syncdefaultsd": "Synchronisation iCloud",
           "parsecd": "Suggestions Siri et Spotlight", "assistantd": "Siri", "IMDPersistenceAgent": "Messages"}
_rdns: dict[str, str | None] = {}
_rdns_pool = concurrent.futures.ThreadPoolExecutor(4)


def _host(ip: str) -> str | None:
    if ip not in _rdns:
        try:
            _rdns[ip] = _rdns_pool.submit(socket.gethostbyaddr, ip).result(timeout=1)[0]
        except Exception:  # noqa: BLE001
            _rdns[ip] = None
    return _rdns[ip]


def connections() -> dict:
    txt = _run(["/usr/sbin/lsof", "+c", "0", "-nP", "-iTCP", "-sTCP:ESTABLISHED", "-F", "pcn"], 15)
    owners = actions.webkit_owners()
    gui = {a["pid"]: a["name"] for a in actions.list_gui_apps()}
    for r in actions.ps_table():
        m = re.search(r"/([^/]+)\.app/", r["cmd"])      # l'appli la plus extérieure qui contient le programme
        if m and r["pid"] not in gui:
            gui[r["pid"]] = m.group(1)
    apps: dict[str, dict] = {}
    pid, cmd = None, None
    for ln in txt.splitlines():
        if not ln:
            continue
        k, v = ln[0], ln[1:]
        if k == "p":
            pid = int(v) if v.isdigit() else None
        elif k == "c":
            cmd = v
        elif k == "n" and "->" in v and pid:
            remote = v.split("->", 1)[1]
            ip, _, port = remote.rpartition(":")
            ip = ip.strip("[]")
            if ip.startswith(("127.", "::1")):
                continue
            name = owners.get(pid) or gui.get(pid) or DAEMONS.get(cmd or "", cmd) or "?"
            a = apps.setdefault(name, {"name": name, "n": 0, "remotes": {}})
            a["n"] += 1
            key = f"{ip}:{port}"
            r = a["remotes"].setdefault(key, {"ip": ip, "port": int(port) if port.isdigit() else None, "n": 0})
            r["n"] += 1
    # noms d'hôtes (en parallèle, 0,6 s au plus chacun, mémorisés)
    ips = {r["ip"] for a in apps.values() for r in a["remotes"].values()}
    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        hosts = dict(zip(ips, ex.map(_host, ips)))
    out = []
    for a in apps.values():
        rem = sorted(a["remotes"].values(), key=lambda r: -r["n"])
        for r in rem:
            r["host"] = hosts.get(r["ip"])
            r["what"] = PORTS.get(r["port"])
        out.append({"name": a["name"], "n": a["n"], "remotes": rem[:12], "more": max(0, len(rem) - 12)})
    out.sort(key=lambda a: -a["n"])
    return {"ts": time.time(), "apps": out}


# ------------------------------------------------------------------ G. iCloud Drive sur le Mac
ICLOUD = HOME / "Library/Mobile Documents"


def _local_size(p: Path, deadline: float) -> tuple[int, int, int]:
    """(octets présents sur le Mac, fichiers présents, fichiers seulement dans iCloud)."""
    loc, n_loc, n_cloud = 0, 0, 0
    for dirpath, dirnames, files in os.walk(p, onerror=lambda e: None):
        if time.time() > deadline:
            break
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for f in files:
            if f.startswith("."):
                continue
            try:
                st = os.lstat(os.path.join(dirpath, f))
            except OSError:
                continue
            if not stat.S_ISREG(st.st_mode):
                continue
            if st.st_flags & SF_DATALESS:
                n_cloud += 1
            else:
                loc += st.st_blocks * 512
                n_loc += 1
    return loc, n_loc, n_cloud


def _pretty(container: str) -> str:
    if container == "com~apple~CloudDocs":
        return "iCloud Drive"
    parts = container.split("~")
    return parts[-1].replace("-", " ") if parts else container


def icloud_state() -> dict:
    if not ICLOUD.is_dir():
        return {"available": False}
    deadline = time.time() + 25
    rows = []
    drive = ICLOUD / "com~apple~CloudDocs"
    tops = []
    try:
        if drive.is_dir():
            tops += [(f"iCloud Drive › {c.name}", c) for c in drive.iterdir() if not c.name.startswith(".") and c.is_dir()]
        tops += [(f"Données de {_pretty(c.name)}", c) for c in ICLOUD.iterdir() if c.name != "com~apple~CloudDocs" and c.is_dir()]
    except OSError:
        return {"available": False}
    for label, p in tops:
        loc, nl, nc = _local_size(p, deadline)
        if loc or nc:
            rows.append({"label": label, "path": str(p).replace(str(HOME), "~", 1), "local": loc, "n_local": nl, "n_cloud": nc})
    rows.sort(key=lambda r: -r["local"])
    return {"available": True, "rows": rows, "local_total": sum(r["local"] for r in rows),
            "partial": time.time() > deadline}


def icloud_evict(p: str) -> dict:
    """Libère la copie locale (le fichier reste dans iCloud). Seulement sous iCloud Drive, jamais ailleurs."""
    path = Path(p.replace("~", str(HOME), 1)) if p.startswith("~/") else Path(p)
    try:
        real = path.resolve()
    except OSError:
        return {"ok": False, "msg": "Chemin invalide."}
    if path.is_symlink() or ICLOUD.resolve() not in real.parents or not real.is_dir():
        return {"ok": False, "msg": "Seuls les dossiers iCloud peuvent être libérés."}
    before = _local_size(real, time.time() + 20)[0]
    n_ok = n_fail = 0
    deadline = time.time() + 240
    for dirpath, dirnames, files in os.walk(real, onerror=lambda e: None):
        if time.time() > deadline:
            break
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for f in files:
            fp = os.path.join(dirpath, f)
            try:
                st = os.lstat(fp)
            except OSError:
                continue
            if f.startswith(".") or not stat.S_ISREG(st.st_mode) or st.st_flags & SF_DATALESS:
                continue
            r = subprocess.run(["/usr/bin/brctl", "evict", fp], capture_output=True, text=True, timeout=30)
            n_ok += r.returncode == 0
            n_fail += r.returncode != 0
    time.sleep(1)
    after = _local_size(real, time.time() + 20)[0]
    return {"ok": n_ok > 0, "freed": max(0, before - after), "n_ok": n_ok, "n_fail": n_fail,
            "msg": f"{n_ok} fichier(s) libéré(s)" + (f", {n_fail} pas encore envoyé(s) dans iCloud" if n_fail else "")}
