"""Inventaire matériel détaillé d'Auspex : ports USB-C (contrats USB-PD, compteurs), Wi-Fi, Bluetooth,
écrans, volumes du SSD, composition de la mémoire et suivi des applis qui grossissent.

Lecture seule. Les commandes lentes (system_profiler, diskutil) sont relues toutes les 20 à 60 s,
dans un fil à part : l'interface ne les attend jamais.
"""
from __future__ import annotations

import json
import plistlib
import re
import subprocess
import threading
import time
from collections import deque

import errlog


def _run(cmd: list[str], timeout=15) -> bytes:
    try:
        return subprocess.run(cmd, capture_output=True, timeout=timeout).stdout
    except Exception:  # noqa: BLE001
        return b""


# ---------------------------------------------------------------- USB-PD
def decode_pdo(v: int) -> dict | None:
    """Décode un « Power Data Object » USB-PD (ce qu'un chargeur propose)."""
    if not v:
        return None
    kind = (v >> 30) & 0b11
    if kind == 0:   # tension fixe
        volts, amps = ((v >> 10) & 0x3FF) * 0.05, (v & 0x3FF) * 0.01
        return {"type": "fixe", "v": round(volts, 2), "a": round(amps, 2), "w": round(volts * amps, 1)}
    if kind == 3 and ((v >> 28) & 0b11) == 0:   # PPS (tension réglable)
        vmax, vmin, amps = ((v >> 17) & 0xFF) * 0.1, ((v >> 8) & 0xFF) * 0.1, (v & 0x7F) * 0.05
        return {"type": "réglable", "vmin": round(vmin, 1), "v": round(vmax, 1), "a": round(amps, 2), "w": round(vmax * amps, 1)}
    return {"type": "autre"}


def read_pd_ports() -> list[dict]:
    """Compteurs et dernier contrat USB-PD de chaque port USB-C, tenus par le contrôleur de port."""
    raw = _run(["/usr/sbin/ioreg", "-rw0", "-a", "-c", "AppleSmartBattery"], timeout=8)
    try:
        d = plistlib.loads(raw)[0]
    except Exception:  # noqa: BLE001
        return []
    out = []
    for i, p in enumerate(d.get("PortControllerInfo") or []):
        g = lambda k: p.get("PortController" + k)  # noqa: E731
        pdos = [x for x in (decode_pdo(v) for v in (g("PortPDO") or [])) if x]
        rdo = g("ActiveContractRdo") or 0
        pos = (rdo >> 28) & 0xF
        out.append({
            "n": i + 1,
            "attach": g("AttachCount"), "detach": g("DetachCount"),
            "hard_resets": g("HardResetCount"), "shorts": g("ShortDetectCount"),
            "errors": sum(int(g(k) or 0) for k in ("I2cErrCount", "VdoFailCount", "StuckCmdCount", "WakeFailCount",
                                                   "InpFetEnFailCount", "CapMismatch")),
            "rejects": int(g("SrdoRejectCount") or 0) + int(g("SrdyRejectCount") or 0),
            "pdos": pdos,
            "contract": pos if rdo and 1 <= pos <= len(pdos) else None,
            "fw": g("FwVersion"),
        })
    return out


# ---------------------------------------------------------------- system_profiler
def _sp(*types: str) -> dict:
    try:
        return json.loads(_run(["/usr/sbin/system_profiler", "-json", "-detailLevel", "basic", *types], timeout=30) or b"{}")
    except ValueError:
        return {}


def _num(s, pat=r"-?\d+(?:[.,]\d+)?"):
    m = re.search(pat, str(s or ""))
    return float(m.group(0).replace(",", ".")) if m else None


def read_wifi(sp: dict) -> dict | None:
    for itf in (sp.get("SPAirPortDataType") or [{}])[0].get("spairport_airport_interfaces", []):
        cur = itf.get("spairport_current_network_information")
        if itf.get("_name") != "en0":
            continue
        if not cur or "spairport_network_channel" not in cur:
            return {"connected": False, "card": itf.get("spairport_wireless_card_type", "").replace("spairport_wireless_card_type_", "")}
        sig, noise = (str(cur.get("spairport_signal_noise", "")).split("/") + [""])[:2]
        sig, noise = _num(sig), _num(noise)
        ch = str(cur.get("spairport_network_channel", ""))
        band = re.search(r"\((\d+)GHz, (\d+)MHz\)", ch)
        snr = sig - noise if sig is not None and noise is not None else None
        quality = None if snr is None else "excellente" if snr >= 40 else "bonne" if snr >= 25 else "moyenne" if snr >= 15 else "faible"
        return {
            "connected": True, "channel": int(_num(ch) or 0) or None,
            "band_ghz": int(band.group(1)) if band else None, "width_mhz": int(band.group(2)) if band else None,
            "phy": cur.get("spairport_network_phymode"), "rate": _num(cur.get("spairport_network_rate")),
            "mcs": cur.get("spairport_network_mcs"), "signal": sig, "noise": noise, "snr": snr, "quality": quality,
            "security": str(cur.get("spairport_security_mode", "")).replace("spairport_security_mode_", "").replace("_", " ").upper(),
            "neighbours": len(itf.get("spairport_airport_other_local_wireless_networks") or []),
        }
    return None


def read_bluetooth(sp: dict) -> dict | None:
    bt = (sp.get("SPBluetoothDataType") or [{}])[0]
    ctl = bt.get("controller_properties") or {}
    if not ctl:
        return None
    devices = []
    for group, connected in (("device_connected", True), ("device_not_connected", False)):
        for entry in bt.get(group) or []:
            for name, info in entry.items():
                bats = {k.replace("device_batteryLevel", "").lower() or "main": _num(v)
                        for k, v in info.items() if k.startswith("device_batteryLevel")}
                devices.append({"name": name, "connected": connected,
                                "kind": info.get("device_minorType") or info.get("device_majorType"),
                                "battery": bats or None})
    devices.sort(key=lambda x: (not x["connected"], x["name"].lower()))
    return {"on": ctl.get("controller_state") == "attrib_on", "chip": ctl.get("controller_chipset"),
            "devices": devices[:20]}


def read_displays(sp: dict) -> list[dict]:
    out = []
    for gpu in sp.get("SPDisplaysDataType") or []:
        for dsp in gpu.get("spdisplays_ndrvs") or []:
            res = str(dsp.get("_spdisplays_resolution", ""))
            out.append({
                "name": dsp.get("_name"),
                "internal": dsp.get("spdisplays_connection_type") == "spdisplays_internal",
                "pixels": dsp.get("_spdisplays_pixels"),
                "looks_like": res.split("@")[0].strip() or None,
                "hz": _num(res.split("@")[1]) if "@" in res else None,
                "main": dsp.get("spdisplays_main") == "spdisplays_yes",
            })
    return out


def read_power_settings(sp: dict) -> dict | None:
    """Réglages d'énergie de macOS (sur secteur et sur batterie) et état de la batterie vu par macOS."""
    out = {}
    for blk in sp.get("SPPowerDataType") or []:
        if blk.get("_name") == "spbattery_information":
            h = blk.get("sppower_battery_health_info") or {}
            out["condition"] = h.get("sppower_battery_health")
            out["max_capacity"] = h.get("sppower_battery_health_maximum_capacity")
        if blk.get("_name") == "sppower_information":
            for src, key in (("AC Power", "ac"), ("Battery Power", "battery")):
                b = blk.get(src) or {}
                if b:
                    out[key] = {"display_sleep": b.get("Display Sleep Timer"), "system_sleep": b.get("System Sleep Timer"),
                                "lowpower": b.get("LowPowerMode") in ("Yes", 1, True),
                                "dim": b.get("ReduceBrightness") in ("Yes", 1, True),
                                "wake_lan": b.get("Wake On LAN") in ("Yes", 1, True)}
    return out or None


# ---------------------------------------------------------------- volumes du SSD
ROLES = {"System": "macOS (système)", "Data": "Tes données et tes applis", "Preboot": "Démarrage (Preboot)",
         "Recovery": "Récupération", "VM": "Mémoire virtuelle (swap)", "Update": "Mises à jour"}


def read_volumes() -> dict | None:
    raw = _run(["/usr/sbin/diskutil", "apfs", "list", "-plist"], timeout=20)
    try:
        d = plistlib.loads(raw)
    except Exception:  # noqa: BLE001
        return None
    for c in d.get("Containers") or []:
        disks = [p.get("DeviceIdentifier") for p in c.get("PhysicalStores") or []]
        vols = []
        for v in c.get("Volumes") or []:
            role = (v.get("Roles") or ["Autre"])[0]
            vols.append({"role": role, "label": ROLES.get(role, role), "used": v.get("CapacityInUse") or 0})
        if not any(v["role"] == "Data" for v in vols):
            continue
        vols.sort(key=lambda v: -v["used"])
        total, free = c.get("CapacityCeiling") or 0, c.get("CapacityFree") or 0
        pre = next((v["used"] for v in vols if v["role"] == "Preboot"), 0)
        return {"total": total, "free": free, "volumes": vols, "disks": disks,
                "preboot_big": pre > 15e9}
    return None


def local_snapshots() -> int:
    out = _run(["/usr/bin/tmutil", "listlocalsnapshots", "/"], timeout=15).decode(errors="replace")
    return sum(1 for line in out.splitlines() if "com.apple" in line)


# ---------------------------------------------------------------- mémoire
def vm_breakdown() -> dict:
    out = _run(["/usr/bin/vm_stat"], timeout=5).decode(errors="replace")
    page, v = 16384, {}
    for line in out.splitlines():
        if "page size of" in line:
            page = int(_num(line.split("page size of")[1]) or page)
        elif ":" in line:
            k, _, x = line.rpartition(":")
            x = x.strip().rstrip(".")
            if x.isdigit():
                v[k.strip().strip('"')] = int(x) * page
    total = int(_run(["/usr/sbin/sysctl", "-n", "hw.memsize"]).strip() or 0)
    wired = v.get("Pages wired down", 0)
    compressed = v.get("Pages occupied by compressor", 0)
    cached = v.get("File-backed pages", 0)
    app = max(0, v.get("Anonymous pages", 0) - v.get("Pages purgeable", 0))
    free = v.get("Pages free", 0) + v.get("Pages speculative", 0)
    other = max(0, total - wired - compressed - cached - app - free)
    return {"total": total, "parts": [
        {"key": "app", "label": "Applis", "bytes": app},
        {"key": "wired", "label": "Réservée par macOS", "bytes": wired},
        {"key": "compressed", "label": "Compressée", "bytes": compressed},
        {"key": "cached", "label": "Cache de fichiers", "bytes": cached},
        {"key": "other", "label": "Autre", "bytes": other},
        {"key": "free", "label": "Libre", "bytes": free}],
        "compressed_raw": v.get("Pages stored in compressor", 0),
        # compteurs cumulés depuis le démarrage, en octets : le fil de lecture en tire un débit
        "counters": {k: v.get(n, 0) for k, n in (("swapout", "Swapouts"), ("swapin", "Swapins"), ("compress", "Compressions"),
                                                  ("decompress", "Decompressions"), ("pageout", "Pageouts"), ("pagein", "Pageins"))},
        "page": page}


def read_disk_io() -> dict | None:
    """Octets lus / écrits sur le SSD interne depuis le démarrage (statistiques du pilote, sans droits)."""
    try:
        out = _run(["/usr/sbin/ioreg", "-c", "IOBlockStorageDriver", "-r", "-k", "Statistics", "-w0"]).decode(errors="replace")
    except Exception:  # noqa: BLE001
        return None
    best = None
    for m in re.finditer(r'"Statistics" = \{([^}]*)\}', out):
        st = dict((k, int(v)) for k, v in re.findall(r'"([^"]+)"=(\d+)', m.group(1)))
        if best is None or st.get("Bytes (Read)", 0) > best.get("Bytes (Read)", 0):   # le SSD interne est de loin le plus lu
            best = st
    if not best:
        return None
    return {"written": best.get("Bytes (Write)"), "read": best.get("Bytes (Read)"),
            "errors": best.get("Errors (Write)", 0) + best.get("Errors (Read)", 0)}


def boot_time() -> float | None:
    m = re.search(r"sec = (\d+)", _run(["/usr/sbin/sysctl", "-n", "kern.boottime"]).decode(errors="replace"))
    return float(m.group(1)) if m else None


def rates(prev: dict | None, cur: dict, dt: float) -> dict | None:
    """Débits en octets par minute entre deux relevés (None au premier relevé ou après un redémarrage)."""
    if not prev or dt <= 0:
        return None
    out = {}
    for k, v in cur.items():
        d = v - prev.get(k, 0)
        if d < 0:
            return None
        out[k] = d * 60 / dt
    return out


class GrowthWatch:
    """Repère les applis dont la mémoire grossit sans arrêt (fuite probable) : un relevé par minute, 30 minutes."""

    def __init__(self):
        self.hist: dict[str, deque] = {}
        self.lock = threading.Lock()

    def sample(self, apps: list[dict]):
        now = time.time()
        with self.lock:
            seen = set()
            for a in apps:
                k = a.get("id") or a.get("name")
                seen.add(k)
                self.hist.setdefault(k, deque(maxlen=31)).append((now, a.get("rss") or 0, a.get("name"), a.get("pid")))
            for k in list(self.hist):
                if k not in seen:
                    del self.hist[k]

    def growing(self) -> list[dict]:
        out = []
        with self.lock:
            for h in self.hist.values():
                if len(h) < 10:
                    continue
                first, lastv = h[0], h[-1]
                grow = lastv[1] - first[1]
                rises = sum(1 for a, b in zip(h, list(h)[1:]) if b[1] >= a[1])
                if grow >= 300 * 1024**2 and rises >= 0.7 * (len(h) - 1):
                    out.append({"name": lastv[2], "pid": lastv[3], "grow": grow, "minutes": round((lastv[0] - first[0]) / 60),
                                "rss": lastv[1]})
        return sorted(out, key=lambda x: -x["grow"])



# ---------------------------------------------------------------- appareils branchés
_USB_CLASS = {1: "audio", 2: "communication", 3: "clavier, souris ou manette", 6: "photo / téléphone", 7: "imprimante",
              8: "stockage", 9: "hub USB", 10: "communication", 11: "lecteur de carte", 14: "caméra", 224: "sans fil", 239: "multifonction"}
_USB_SPEED = {0: 1.5e6, 1: 12e6, 2: 480e6, 3: 5e9, 4: 10e9, 5: 20e9}


def _ioreg(*args: str) -> list:
    try:
        return plistlib.loads(_run(["/usr/sbin/ioreg", "-a", *args]) or b"") or []
    except Exception:  # noqa: BLE001
        return []


def _walk(nodes):
    for n in nodes or []:
        yield n
        yield from _walk(n.get("IORegistryEntryChildren"))


def _power_keys(d: dict) -> dict:
    """Garde les valeurs numériques qui parlent de courant ou de puissance (jamais le n° de série)."""
    return {k: v for k, v in d.items() if isinstance(v, int) and not isinstance(v, bool)
            and re.search(r"power|current|milliamp|watt|sink", k, re.I) and "serial" not in k.lower()}


def read_usb_devices() -> list[dict]:
    out = []
    for d in _walk(_ioreg("-r", "-c", "IOUSBHostDevice", "-l")):
        if "idVendor" not in d:
            continue
        cls = d.get("bDeviceClass") or 0
        if not cls:   # la classe est souvent portée par l'interface
            for ch in _walk(d.get("IORegistryEntryChildren")):
                if ch.get("bInterfaceClass"):
                    cls = ch["bInterfaceClass"]; break
        speed = d.get("UsbLinkSpeed") or _USB_SPEED.get(d.get("Device Speed"))
        out.append({
            "name": d.get("USB Product Name") or d.get("kUSBProductString") or d.get("IORegistryEntryName") or "Appareil USB",
            "vendor": d.get("USB Vendor Name") or d.get("kUSBVendorString"),
            "kind": _USB_CLASS.get(cls), "hub": cls == 9, "speed_bps": speed,
            "power": _power_keys(d),
        })
    return out


def read_typec() -> list[dict]:
    """Ports USB-C / Thunderbolt : actif ou non, et ce qui y passe (USB, Thunderbolt, écran)."""
    out = []
    for d in _ioreg("-r", "-k", "ConnectionActive"):
        name = d.get("PortDescription") or d.get("Description")
        if not name or not str(name).startswith("Port-"):
            continue
        out.append({"port": str(name).replace("Port-", "").replace("@", " "), "active": bool(d.get("ConnectionActive")),
                    "transports": [t for t in (d.get("TransportsActive") or []) if t != "CC"], "power": _power_keys(d)})
    return out


def read_external_disks() -> list[dict]:
    try:
        lst = plistlib.loads(_run(["/usr/sbin/diskutil", "list", "-plist", "external", "physical"]) or b"")
    except Exception:  # noqa: BLE001
        return []
    out = []
    for whole in lst.get("AllDisksAndPartitions", []):
        try:
            info = plistlib.loads(_run(["/usr/sbin/diskutil", "info", "-plist", whole["DeviceIdentifier"]]))
        except Exception:  # noqa: BLE001
            info = {}
        vols = []
        for p in (whole.get("Partitions") or []) + (whole.get("APFSVolumes") or []):
            if p.get("MountPoint"):
                try:
                    vi = plistlib.loads(_run(["/usr/sbin/diskutil", "info", "-plist", p["DeviceIdentifier"]]))
                except Exception:  # noqa: BLE001
                    vi = {}
                vols.append({"name": p.get("VolumeName") or vi.get("VolumeName"), "size": vi.get("TotalSize") or p.get("Size"),
                             "free": vi.get("APFSContainerFree") or vi.get("FreeSpace"), "fs": vi.get("FilesystemName")})
        out.append({"name": info.get("MediaName") or whole["DeviceIdentifier"], "size": info.get("TotalSize") or whole.get("Size"),
                    "protocol": info.get("BusProtocol"), "ssd": info.get("SolidState"), "volumes": vols})
    return out

# ---------------------------------------------------------------- fil de lecture
class InventoryReader(threading.Thread):
    def __init__(self, state, apps_fn):
        super().__init__(daemon=True)
        self.state, self.apps_fn = state, apps_fn
        self.on_sample = None      # branché par le serveur sur l'historique (mémoire par appli, écritures SSD)
        self.top: list[dict] = []
        self.growth = GrowthWatch()

    def run(self):
        n = 0
        sp, vols, snaps, ext, air = {}, None, 0, [], None
        prev, prev_t = None, 0.0
        while True:
            try:
                if n % 3 == 0:          # toutes les 60 s
                    # le Wi-Fi fait scanner les réseaux voisins (coûteux pour airportd) : toutes les 3 min seulement
                    if n % 9 == 0 or not sp.get("SPAirPortDataType"):
                        air = _sp("SPAirPortDataType").get("SPAirPortDataType")
                    sp = _sp("SPBluetoothDataType", "SPDisplaysDataType", "SPPowerDataType")
                    sp["SPAirPortDataType"] = air
                    vols, snaps = read_volumes(), local_snapshots()
                    ext = read_external_disks()
                    try:
                        apps = self.apps_fn().get("apps", [])
                        self.growth.sample(apps)
                        self.top = [{"name": a["name"], "pid": a["pid"], "rss": a["rss"], "quittable": a.get("quittable")}
                                    for a in apps[:3]]
                        if self.on_sample:
                            self.on_sample(apps, read_disk_io(), dict(prev or {}))
                    except Exception as e:  # noqa: BLE001
                        errlog.report("mémoire des applis", e)
                mem = vm_breakdown()
                now = time.time()
                mem["rates"] = rates(prev, mem["counters"], now - prev_t)
                mem["since_boot"] = dict(mem["counters"])
                prev, prev_t = mem.pop("counters"), now
                self.state.set(inv={
                    "ts": time.time(), "pd": read_pd_ports(), "wifi": read_wifi(sp), "bluetooth": read_bluetooth(sp),
                    "displays": read_displays(sp), "power": read_power_settings(sp), "volumes": vols, "snapshots": snaps,
                    "mem": mem, "growing": self.growth.growing(),
                    "usb": read_usb_devices(), "typec": read_typec(), "ext_disks": ext,
                    "top_apps": self.top, "disk_io": read_disk_io(), "boot": boot_time(),
                })
            except Exception as e:  # noqa: BLE001
                errlog.report("inventaire matériel", e)
            n += 1
            import pace
            pace.sleep(20, 60)
