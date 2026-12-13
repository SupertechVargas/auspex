"""
Auspex — alimentation (adaptateur, batterie) et ports USB / Thunderbolt.

Sources, toutes lisibles sans droits administrateur :
  - ioreg -c AppleSmartBattery : adaptateur (watts négociés, tension), batterie
    (cycles, capacité réelle et d'origine, courant), profils USB-PD proposés par le chargeur ;
  - system_profiler SPThunderboltDataType SPUSBHostDataType : prises et appareils branchés.
La puissance instantanée (secteur, machine) vient de macmon, une fois par seconde.
"""
from __future__ import annotations

import json
import plistlib
import re
import subprocess
import threading
import time


def _run(cmd: list[str], timeout=8) -> bytes:
    try:
        return subprocess.run(cmd, capture_output=True, timeout=timeout).stdout
    except Exception:  # noqa: BLE001
        return b""


def read_battery() -> dict | None:
    raw = _run(["/usr/sbin/ioreg", "-rw0", "-a", "-c", "AppleSmartBattery"])
    try:
        d = plistlib.loads(raw)[0]
    except Exception:  # noqa: BLE001
        return None
    bd = d.get("BatteryData") or {}
    ad = d.get("AdapterDetails") or {}
    raw_ad = (d.get("AppleRawAdapterDetails") or [{}])[0] or {}
    design = bd.get("DesignCapacity") or d.get("DesignCapacity")
    full = d.get("AppleRawMaxCapacity") or bd.get("AppleRawMaxCapacity") or bd.get("FullChargeCapacity")
    amps = d.get("InstantAmperage", d.get("Amperage"))
    if isinstance(amps, int) and amps > 2**63:      # certains Mac renvoient un entier non signé
        amps -= 2**64
    volts = d.get("Voltage")
    t_full = d.get("AvgTimeToFull")
    t_empty = d.get("AvgTimeToEmpty")
    adapter = None
    if d.get("ExternalConnected") and ad:
        adapter = {
            "watts": ad.get("Watts"),
            "volts": (ad.get("AdapterVoltage") or 0) / 1000 or None,
            "amps": (ad.get("Current") or 0) / 1000 or None,
            "name": ad.get("Name") or ad.get("Description"),
            "maker": ad.get("Manufacturer"),
            "wireless": bool(ad.get("IsWireless")),
            "profiles": [{"v": p.get("MaxVoltage", 0) / 1000, "a": p.get("MaxCurrent", 0) / 1000}
                         for p in raw_ad.get("UsbHvcMenu") or []],
            "profile_used": raw_ad.get("UsbHvcHvcIndex"),
        }
    reason = (d.get("ChargerData") or {}).get("NotChargingReason") or 0
    return {
        "pct": bd.get("CurrentCapacity") if bd.get("CurrentCapacity") is not None else d.get("CurrentCapacity"),
        "plugged": bool(d.get("ExternalConnected")),
        "charging": bool(d.get("IsCharging")),
        "full": bool(d.get("FullyCharged")),
        "not_charging_reason": reason,
        "cycles": d.get("CycleCount"),
        "cycles_design": d.get("DesignCycleCount9C"),
        "design_mah": design,
        "full_mah": full,
        # mesure brute du jour (varie avec la température et la charge) : sert à la courbe d'usure
        "health_pct": round(100 * full / design, 1) if design and full else None,
        # le chiffre affiché par Apple (Réglages > Batterie > Capacité maximale) : valeur lissée par macOS
        "apple_pct": d.get("MaxCapacity") if isinstance(d.get("MaxCapacity"), int) and 0 < d.get("MaxCapacity") <= 110 else None,
        "volts": volts / 1000 if volts else None,
        "amps": amps / 1000 if isinstance(amps, int) else None,
        "watts": round(volts * amps / 1e6, 2) if volts and isinstance(amps, int) else None,
        "min_to_full": t_full if isinstance(t_full, int) and 0 < t_full < 65535 else None,
        "min_to_empty": t_empty if isinstance(t_empty, int) and 0 < t_empty < 65535 else None,
        "adapter": adapter,
        "nominal_mah": bd.get("NominalChargeCapacity"),
        "remaining_mah": bd.get("RemainingCapacity") or bd.get("AppleRawCurrentCapacity"),
        "wh_full": round(full * volts / 1e6, 1) if full and volts else None,
        "plugs": sum(int(p.get("PortControllerAttachCount") or 0) for p in d.get("PortControllerInfo") or []) or None,
        "extra": read_battery_extra(),
        # Ce que le Mac fournit à un appareil branché (téléphone en charge…), mesuré par le contrôleur du port.
        "power_out": [{"port": po.get("PortIndex"), "w": (po.get("Watts") or 0) / 1000,
                       "v": (po.get("AdapterVoltage") or 0) / 1000, "a": (po.get("Current") or 0) / 1000,
                       "contract_w": (po.get("PDPowermW") or 0) / 1000,
                       "cfg_v": (po.get("ConfiguredVoltage") or 0) / 1000, "cfg_a": (po.get("ConfiguredCurrent") or 0) / 1000}
                      for po in d.get("PowerOutDetails") or [] if isinstance(po, dict)],
    }


_extra_cache: dict = {"t": 0.0, "v": None}


def read_battery_extra() -> dict | None:
    """Température, cellules et souvenirs de la batterie (comme coconutBattery). Relu toutes les 60 s."""
    if time.time() - _extra_cache["t"] < 60:
        return _extra_cache["v"]
    out = None
    try:
        tree = plistlib.loads(_run(["/usr/sbin/ioreg", "-rlw0", "-a", "-c", "AppleSmartBattery"]))[0]
        temps, cells, life = [], [], {}

        def walk(x):
            if isinstance(x, dict):
                bd = x.get("BatteryData")
                if isinstance(bd, dict):
                    if isinstance(bd.get("Temperature"), int):
                        temps.append(bd["Temperature"])
                    if isinstance(bd.get("CellVoltage"), int):
                        cells.append(bd["CellVoltage"])
                    if isinstance(bd.get("LifetimeData"), dict):
                        life.update({k: v for k, v in bd["LifetimeData"].items() if isinstance(v, int)})
                for v in x.values():
                    walk(v)
            elif isinstance(x, list):
                for v in x:
                    walk(v)
        walk(tree)

        def deg(v):   # dixièmes de degré, parfois écrits comme un entier non signé
            if not isinstance(v, int):
                return None
            if v > 2**63:
                v -= 2**64
            return v / 10 if -500 < v < 1000 else None
        out = {
            "temp_c": temps[0] / 100 if temps and 0 < temps[0] < 10000 else None,
            "cells_mv": cells or None,
            "cell_spread_mv": max(cells) - min(cells) if len(cells) > 1 else None,
            "life_max_c": deg(life.get("MaximumTemperature")),
            # MinimumTemperature n'est pas affichée : valeur non vérifiable (−10,9 °C relevé, peut-être non initialisée)
            "life_avg_c": deg(life.get("AverageTemperature")),
        }
    except Exception:  # noqa: BLE001
        out = None
    _extra_cache.update(t=time.time(), v=out)
    return out


def _speed(s: str | None) -> str | None:
    if not s:
        return None
    return s.replace("Up to ", "jusqu'à ").replace("Gb/s", "Gbit/s").replace("Mb/s", "Mbit/s")


def _usb_device(it: dict) -> dict:
    """Champs utiles d'un appareil USB, quels que soient les noms exacts de la version de macOS."""
    out = {"name": it.get("_name"), "children": []}
    for k, v in it.items():
        kl = k.lower()
        if isinstance(v, (dict, list)):
            continue
        if "vendor" in kl and "id" not in kl:
            out["vendor"] = v
        elif "speed" in kl:
            out["speed"] = _speed(str(v))
        elif "currentrequired" in kl.replace("_", "") or "current_required" in kl:
            out["ma_required"] = v
        elif "currentavailable" in kl.replace("_", "") or "current_available" in kl:
            out["ma_available"] = v
        elif "serial" in kl:
            continue
        elif kl in ("bsd_name", "media_name"):
            out["disk"] = v
    for ch in it.get("_items") or []:
        out["children"].append(_usb_device(ch))
    return out


def read_ports() -> dict:
    raw = _run(["/usr/sbin/system_profiler", "-json", "-detailLevel", "full",
                "SPThunderboltDataType", "SPUSBHostDataType"], timeout=15)
    try:
        d = json.loads(raw or b"{}")
    except ValueError:
        d = {}
    ports = []
    for bus in d.get("SPThunderboltDataType") or []:
        rec = bus.get("receptacle_1_tag") or {}
        devices = [{"name": it.get("_name") or it.get("device_name_key"), "vendor": it.get("vendor_name_key"),
                    "speed": _speed(rec.get("current_speed_key"))} for it in bus.get("_items") or []]
        ports.append({
            "id": rec.get("receptacle_id_key") or bus.get("_name"),
            "kind": "Thunderbolt / USB 4",
            "speed": _speed(rec.get("current_speed_key")),
            "busy": rec.get("receptacle_status_key") not in (None, "receptacle_no_devices_connected"),
            "devices": devices,
        })
    usb = []
    for bus in d.get("SPUSBHostDataType") or []:
        for it in bus.get("_items") or []:
            usb.append(_usb_device(it))
    ports.sort(key=lambda p: str(p["id"]))
    return {"ports": ports, "usb": usb}


IPHONE_BIN: str | None = None     # bin/iphoneinfo, fixé par le serveur après contrôle d'empreinte
_iphone = {"data": None, "ts": 0.0, "busy": False, "sig": None}


def _read_iphone():
    try:
        out = subprocess.run([IPHONE_BIN], capture_output=True, text=True, timeout=20).stdout
        d = json.loads(out or "{}")
        _iphone["data"] = (d.get("devices") or [None])[0]
    except Exception:  # noqa: BLE001
        _iphone["data"] = None
    _iphone["ts"], _iphone["busy"] = time.time(), False


def iphone_poll(active_ports: list[dict]) -> dict | None:
    """iPhone/iPad branché : relu à chaque changement de port, puis toutes les 60 s (3 s de lecture, en tâche de fond)."""
    if not IPHONE_BIN:
        return None
    on = [p["port"] for p in active_ports if p.get("active")]
    if not on:
        _iphone.update(data=None, sig=None)
        return None
    sig = tuple(on)
    if not _iphone["busy"] and (sig != _iphone["sig"] or time.time() - _iphone["ts"] > 60):
        _iphone.update(busy=True, sig=sig)
        threading.Thread(target=_read_iphone, daemon=True).start()
    return _iphone["data"]


class HwReader(threading.Thread):
    def __init__(self, state, every=3.0):
        super().__init__(daemon=True)
        self.state, self.every = state, every

    def run(self):
        import errlog
        ports, sig, t_ports = {"ports": [], "usb": []}, None, 0.0
        while True:
            try:
                # system_profiler coûte ~0,1 s de processeur : relu seulement quand un appareil change, ou toutes les 30 s
                cur, active = _plug_signature()
                if cur != sig or time.time() - t_ports > 30:
                    ports, sig, t_ports = read_ports(), cur, time.time()
                hw = {"battery": read_battery(), "ts": time.time(), "usbc": active, "iphone": iphone_poll(active)}
                hw.update(ports)
                self.state.set(hw=hw)
            except Exception as e:  # noqa: BLE001
                errlog.report("batterie et ports", e)
            import pace
            pace.sleep(self.every, 15)


def _plug_signature() -> tuple[bytes, list[dict]]:
    """Empreinte bon marché (~10 ms) de ce qui est branché, et l'état de chaque port USB-C (relu toutes les 3 s).

    Un téléphone en charge seule (verrouillé, ou câble sans données) n'apparaît pas en USB : seul son port
    passe « ConnectionActive = Yes », avec le transport « CC ». C'est ce qui permet de dire sur quel port il est.
    """
    names = b"\n".join(ln.split(b"<class")[0].strip() for ln in
                        _run(["/usr/sbin/ioreg", "-r", "-c", "IOUSBHostDevice", "-d", "1"], timeout=5).splitlines() if b"+-o" in ln)
    txt = _run(["/usr/sbin/ioreg", "-r", "-k", "ConnectionActive", "-d", "1"], timeout=5).decode(errors="replace")
    ports = []
    for block in txt.split("+-o ")[1:]:
        n = re.search(r'"PortNumber" = (\d+)', block)
        a = re.search(r'"ConnectionActive" = (Yes|No)', block)
        if not (n and a):
            continue
        tr = re.search(r'"TransportsActive" = \(([^)]*)\)', block)
        ports.append({"port": int(n.group(1)), "active": a.group(1) == "Yes",
                      "transports": re.findall(r'"([^"]+)"', tr.group(1)) if tr else []})
    ports.sort(key=lambda x: x["port"])
    sig = names + "".join(f"{x['port']}{int(x['active'])}{','.join(x['transports'])};" for x in ports).encode()
    return sig, ports
