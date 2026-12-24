#!/usr/bin/env python3
"""Vérifications automatiques d'Auspex (bibliothèque standard uniquement).

    python3 tests/run.py

Elles tournent aussi sur GitHub à chaque pull request (.github/workflows/tests.yml).
Le serveur est lancé en mode démo (données simulées) sur un port libre : rien n'est modifié sur le Mac.
"""
from __future__ import annotations

import hashlib
import hmac
import http.client
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
WEB = SRC / "web"
JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"
sys.path.insert(0, str(SRC))


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def checkup_limits(cfg, ram):
    import checkup
    return checkup.swap_limits(cfg["thresholds"]["swap_gb"], ram, cfg.get("swap_manual"))


class Settings(unittest.TestCase):
    """Les réglages ne laissent passer que des valeurs prévues."""

    def setUp(self):
        import settings
        self.s = settings

    def test_rejects_unknown_and_out_of_range(self):
        c = self.s.clean({"interval_ms": 3, "internet_host": "evil.example", "history_days": True,
                          "thresholds": {"cpu_temp": [10, 500], "nope": [1, 2]}, "extra": 1})
        self.assertNotIn("interval_ms", c)
        self.assertNotIn("internet_host", c)
        self.assertNotIn("history_days", c)
        self.assertNotIn("extra", c)
        self.assertNotIn("nope", c.get("thresholds", {}))
        self.assertNotIn("cpu_temp", c.get("thresholds", {}))

    def test_accepts_valid(self):
        c = self.s.clean({"interval_ms": 1000, "history_days": 30, "thresholds": {"cpu_temp": [80, 95]}})
        self.assertEqual(c["interval_ms"], 1000)
        self.assertEqual(c["thresholds"]["cpu_temp"], [80, 95])


class ActionSignature(unittest.TestCase):
    """Lancé par l'app, le serveur exige pour chaque action sensible une signature que seule l'app peut faire (après Touch ID)."""

    @classmethod
    def setUpClass(cls):
        cls.port, cls.token, cls.key = free_port(), secrets.token_urlsafe(32), secrets.token_hex(32)
        env = {k: v for k, v in os.environ.items() if k != "AUSPEX_TOKEN"}
        env["AUSPEX_APP"] = "1"
        cls.proc = subprocess.Popen([sys.executable, "-I", "-B", str(SRC / "server.py"), "--demo", "--no-browser",
                                     "--port", str(cls.port)], env=env, stdin=subprocess.PIPE,
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cls.proc.stdin.write(f"{cls.token}\n{cls.key}\n".encode())
        cls.proc.stdin.close()
        for _ in range(100):
            try:
                socket.create_connection(("127.0.0.1", cls.port), 0.2).close()
                return
            except OSError:
                time.sleep(0.1)
        raise RuntimeError("serveur non démarré")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(10)

    def sign(self, path, body, ts=None, nonce=None):
        ts, nonce = str(int(ts or time.time())), nonce or secrets.token_hex(16)
        msg = "\n".join([ts, nonce, path, hashlib.sha256(body).hexdigest()]).encode()
        return f"{ts}.{nonce}." + hmac.new(self.key.encode(), msg, hashlib.sha256).hexdigest()

    def post(self, path, body, sig=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"X-Auspex-Token": self.token, "Content-Type": "application/json"}
        if sig:
            h["X-Auspex-Action"] = sig
        c.request("POST", path, body, h)
        return c.getresponse().status

    def test_token_alone_is_not_enough(self):
        self.assertEqual(self.post("/api/trash", b'{"ids":[]}'), 403)

    def test_signed_action_passes_once(self):
        body = b'{"ids":[]}'
        sig = self.sign("/api/trash", body)
        self.assertEqual(self.post("/api/trash", body, sig), 200)
        self.assertEqual(self.post("/api/trash", body, sig), 403, "signature rejouée")

    def test_signature_bound_to_path_body_and_time(self):
        body = b'{"ids":[]}'
        self.assertEqual(self.post("/api/trash", b'{"ids":["i1"]}', self.sign("/api/trash", body)), 403)
        self.assertEqual(self.post("/api/purge", body, self.sign("/api/trash", body)), 403)
        self.assertEqual(self.post("/api/trash", body, self.sign("/api/trash", body, ts=time.time() - 600)), 403)

    def test_harmless_action_needs_no_signature(self):
        self.assertEqual(self.post("/api/scan", b"{}"), 200)

    def test_same_list_as_the_interface(self):
        import authz
        js = (WEB / "app.js").read_text(encoding="utf-8").split("const SENSITIVE", 1)[1].split("};", 1)[0]
        self.assertEqual(set(re.findall(r'"(/api/[a-z0-9/_-]+)":', js)), set(authz.SENSITIVE))

    def test_token_never_in_server_environment(self):
        swift = (ROOT / "app" / "main.swift").read_text(encoding="utf-8")
        self.assertNotIn('env["AUSPEX_TOKEN"]', swift)


class AuditFixes(unittest.TestCase):
    def test_hardlinks_and_clones_are_not_duplicates(self):
        import dupes
        with tempfile.TemporaryDirectory() as d:
            home = Path(d).resolve()
            (home / "Documents").mkdir()
            a = home / "Documents" / "a.bin"
            a.write_bytes(os.urandom(2 * 1024 * 1024))
            os.sync()
            os.link(a, home / "Documents" / "lien.bin")
            subprocess.run(["/bin/cp", "-c", str(a), str(home / "Documents" / "clone.bin")], check=True)
            old = dupes.HOME, dict(dupes._cfg)
            dupes.HOME = home
            dupes.configure(1024, None)
            try:
                self.assertEqual(dupes.find_groups(), [])
                (home / "Documents" / "copie.bin").write_bytes(a.read_bytes())
                os.sync()
                g = dupes.find_groups()
                self.assertEqual([len(x["files"]) for x in g], [2], "la vraie copie reste un doublon")
            finally:
                dupes.HOME = old[0]
                dupes._cfg.update(old[1])

    def test_swap_thresholds_follow_the_ram(self):
        import checkup
        self.assertEqual(checkup.swap_limits([2, 6], 8 * 1024 ** 3), [4, 8])
        self.assertEqual(checkup.swap_limits([2, 6], 16 * 1024 ** 3), [2, 6])
        self.assertEqual(checkup.swap_limits([3, 9], 8 * 1024 ** 3), [3, 9], "un réglage choisi est respecté")

    def test_swap_manual_choice_is_respected(self):
        """6.5.1 : un choix manuel 2/6 vaut 2/6, même sur 8 Go ; sans choix, les seuils suivent la RAM."""
        import checkup
        g = 1024 ** 3
        self.assertEqual(checkup.swap_limits([2, 6], 8 * g, manual=True), [2, 6])
        self.assertEqual(checkup.swap_limits([2, 6], 8 * g, manual=False), [4, 8])
        self.assertEqual(checkup.swap_limits([2, 6], 8 * g), [4, 8], "ancien réglage 2/6 sans choix = automatique")
        self.assertEqual(checkup.swap_limits([3, 9], 8 * g, manual=False), [3, 9], "ancien réglage 3/9 gardé")
        self.assertEqual(checkup.swap_limits([2, 6], None, manual=False), [2, 6], "RAM inconnue : seuils d'origine")

    def test_restart_advice_follows_swap_limits(self):
        """Le conseil de redémarrage utilise la moitié du seuil « attention » (1 Go sur 16 Go, 2 Go sur 8 Go)."""
        import care
        g = 1024 ** 3
        self.assertIsNone(care.restart_advice(6, 1.5 * g, 4), "8 Go : 1,5 Go de swap est normal")
        self.assertIsNotNone(care.restart_advice(6, 1.5 * g, 2), "16 Go : 1,5 Go de swap vaut un conseil")
        self.assertIsNotNone(care.restart_advice(6, 2.5 * g, 4))
        self.assertIsNone(care.restart_advice(3, 5 * g, 4), "moins de 5 jours : pas de conseil")
        self.assertIn("15 jours", care.restart_advice(15, 0, 4)["why"])

    def test_swap_setting_saved_only_when_chosen(self):
        import settings
        tmp = Path(tempfile.mkdtemp(prefix="auspex-set-"))
        old = settings.PATH
        settings.PATH = tmp / "settings.json"
        try:
            # champs envoyés tels quels par l'écran sans choix : on n'enregistre pas le swap
            r = settings.save({"swap_manual": False, "thresholds": {"swap_gb": [4, 8], "cpu_temp": [80, 95]}})
            self.assertNotIn("swap_gb", r["thresholds"])
            self.assertEqual(r["thresholds"]["cpu_temp"], [80, 95])
            self.assertIs(r["swap_manual"], False)
            # choix manuel 2/6 : gardé, et relu avec son drapeau
            r = settings.save({"swap_manual": True, "thresholds": {"swap_gb": [2, 6]}})
            self.assertEqual(r["thresholds"]["swap_gb"], [2, 6])
            cfg = {"thresholds": {"swap_gb": [2, 6]}}
            settings.apply(cfg)
            self.assertIs(cfg["swap_manual"], True)
            self.assertEqual(cfg["thresholds"]["swap_gb"], [2, 6])
            # retour à l'automatique : le seuil enregistré disparaît
            r = settings.save({"swap_manual": False})
            self.assertNotIn("swap_gb", r.get("thresholds", {}))
            # ancien fichier de Pierre-Jean : 2/6 enregistré sans drapeau = automatique
            settings.PATH.write_text(json.dumps({"thresholds": {"swap_gb": [2, 6]}}), encoding="utf-8")
            cfg = {"thresholds": {"swap_gb": [2, 6]}}
            settings.apply(cfg)
            self.assertIs(cfg["swap_manual"], False)
            self.assertEqual(checkup_limits(cfg, 8 * 1024 ** 3), [4, 8])
            # drapeau non booléen : ignoré
            self.assertNotIn("swap_manual", settings.clean({"swap_manual": "oui"}))
        finally:
            settings.PATH = old
            shutil.rmtree(tmp, ignore_errors=True)

    def test_purge_is_not_sold_as_memory(self):
        import checkup
        self.assertEqual(checkup.FIXES["Saturation de la mémoire"]["kind"], "go")

    def test_readme_names_every_network_exit(self):
        r = (ROOT / "README.md").read_text(encoding="utf-8")
        for word in ("1.1.1.1", "GitHub", "softwareupdate"):
            self.assertIn(word, r)

    def test_new_storage_targets(self):
        import actions
        self.assertIn(".ollama/models", [c[0] for c in actions.DEV_CACHES])
        self.assertIn("Library/Application Support/MobileSync/Backup", [c[0] for c in actions.PRIVATE_DIRS])

    def test_guided_cleanup_and_incident_help(self):
        for name in ("clean.js", "guide.js"):
            src = (WEB / name).read_text(encoding="utf-8")
            self.assertIn("esc(", src, name)
            self.assertNotRegex(src, r"\bfetch\([^)]*POST", f"{name} : passer par post(), qui demande Touch ID")
            self.assertIn(f'src="/{name}"', (WEB / "index.html").read_text(encoding="utf-8"))
            self.assertIn(f'"/{name}"', (SRC / "server.py").read_text(encoding="utf-8"))
        clean = (WEB / "clean.js").read_text(encoding="utf-8")
        self.assertIn('post("/api/trash"', clean)
        self.assertNotRegex(clean, r'type="checkbox"[^>]*\bchecked\b', "rien n'est coché d'office")


class Server(unittest.TestCase):
    """Sécurité du serveur local : jeton, hôte, origine, chemins, fichiers servis."""

    @classmethod
    def setUpClass(cls):
        cls.port = free_port()
        cls.token = secrets.token_urlsafe(32)
        cls.tmp = tempfile.mkdtemp(prefix="auspex-test-")
        env = {**os.environ, "AUSPEX_TOKEN": cls.token}
        cls.proc = subprocess.Popen([sys.executable, "-I", "-B", str(SRC / "server.py"), "--demo", "--no-browser",
                                     "--port", str(cls.port), "--log", cls.tmp],
                                    env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(60):
            try:
                if cls.get("/api/ping")[0] == 200:
                    break
            except OSError:
                time.sleep(0.25)
        else:
            raise RuntimeError("le serveur de test n'a pas démarré")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(10)
        shutil.rmtree(cls.tmp, ignore_errors=True)

    @classmethod
    def req(cls, method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", cls.port, timeout=10)
        h = {"Host": f"127.0.0.1:{cls.port}", **(headers or {})}
        c.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
        for k, v in h.items():
            c.putheader(k, v)
        data = json.dumps(body).encode() if body is not None else b""
        if body is not None:
            c.putheader("Content-Type", "application/json")
            c.putheader("Content-Length", str(len(data)))
        c.endheaders(data or None)
        r = c.getresponse()
        out = (r.status, r.read(), dict(r.getheaders()))
        c.close()
        return out

    @classmethod
    def get(cls, path, **kw):
        return cls.req("GET", path, **kw)

    def auth(self):
        return {"X-Auspex-Token": self.token}

    def test_api_needs_token(self):
        for p in ("/api/now", "/api/apps", "/api/settings", "/api/boost", "/api/checkup", "/stream"):
            self.assertEqual(self.get(p)[0], 403, p)
        self.assertEqual(self.get("/api/now", headers=self.auth())[0], 200)

    def test_settings_screen_shows_limits_in_use(self):
        """/api/settings renvoie les seuils de swap réellement utilisés (4/8 sur le Mac de démo à 8 Go)."""
        st, body, _ = self.get("/api/settings", headers=self.auth())
        self.assertEqual(st, 200)
        v = json.loads(body)["values"]
        self.assertEqual(v["thresholds"]["swap_gb"], [4, 8])
        self.assertIs(v["swap_manual"], False)
        self.assertEqual(json.loads(body)["swap_auto"], [4, 8], "valeurs de « Revenir à automatique »")

    def test_widget_endpoint_is_minimal(self):
        st, body, _ = self.get("/api/widget")
        self.assertEqual(st, 200)
        d = json.loads(body)
        self.assertLessEqual(set(d), {"cpu_temp", "gpu_temp", "cpu", "mem_pressure", "mem_level", "mem_used", "mem_total",
                                      "disk_free", "disk_total", "power", "battery", "alerts", "ts"})
        self.assertTrue(all(v is None or isinstance(v, (int, float)) for v in d.values()))
        self.assertEqual(self.req("POST", "/api/widget", body={})[0], 403)

    def test_token_in_url_only_for_stream(self):
        self.assertEqual(self.get(f"/api/now?t={self.token}")[0], 403)

    def test_post_needs_token_and_origin(self):
        for p in ("/api/trash", "/api/boost", "/api/lowpower", "/api/settings", "/api/shutdown"):
            self.assertEqual(self.req("POST", p, body={})[0], 403, p)
        st, _, _ = self.req("POST", "/api/lowpower", body={"scope": "all", "on": True},
                            headers={**self.auth(), "Origin": "https://evil.example"})
        self.assertEqual(st, 403)

    def test_host_header_checked(self):
        st, _, _ = self.req("GET", "/api/now", headers={**self.auth(), "Host": "evil.example"})
        self.assertEqual(st, 403)

    def test_no_path_traversal(self):
        for p in ("/../server.py", "/web/../server.py", "/%2e%2e/server.py", "/widgets/../../server.py",
                  "/settings.json", "/widgets/x.py", "/widgets/.hidden.js"):
            self.assertEqual(self.get(p)[0], 403, p)

    def test_every_read_route_answers(self):
        """Chaque lecture de la page répond du JSON. Exclues : les onglets (macOS demanderait une autorisation) et
        les mises à jour (Internet)."""
        src = (SRC / "server.py").read_text(encoding="utf-8").split("def do_GET", 1)[1].split("def do_POST", 1)[0]
        routes = set(re.findall(r'path == "(/api/[a-z0-9/_-]+)"', src)) - {"/api/tabs", "/api/updates"}
        self.assertGreater(len(routes), 25)
        for p in sorted(routes):
            q = {"/api/hello": "?n=" + "a" * 32}.get(p, "")
            for _ in range(3):      # certaines lectures du disque sont longues
                try:
                    st, body, _h = self.get(p + q, headers=self.auth())
                    break
                except socket.timeout:
                    pass
            self.assertIn(st, (200, 503) if p == "/api/history/series" else (200,), p)
            json.loads(body)
        self.assertEqual(self.get("/api/inconnue", headers=self.auth())[0], 404)

    def test_security_headers(self):
        st, _, h = self.get("/")
        self.assertEqual(st, 200)
        csp = h.get("Content-Security-Policy", "")
        self.assertIn("default-src 'none'", csp)
        self.assertIn("script-src 'self'", csp)
        self.assertEqual(h.get("X-Frame-Options"), "DENY")

    def test_widgets_index(self):
        st, body, _ = self.get("/widgets/index.json")
        self.assertEqual(st, 200)
        idx = json.loads(body)
        self.assertTrue(idx["js"])
        for name in idx["js"] + idx["css"]:
            self.assertRegex(name, r"^[a-z0-9][a-z0-9-]*\.(js|css)$")
            self.assertEqual(self.get("/widgets/" + name)[0], 200, name)

    def test_bad_bodies(self):
        for raw in (b"[]", b'"x"', b"nonjson"):
            c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
            c.request("POST", "/api/boost", body=raw, headers={**self.auth(), "Host": f"127.0.0.1:{self.port}",
                                                                  "Content-Type": "application/json"})
            self.assertEqual(c.getresponse().status, 400)
            c.close()


class Inventory(unittest.TestCase):
    """Inventaire matériel : décodage USB-PD et repérage des fuites mémoire, sans dépendre du Mac."""

    def test_decode_pdo(self):
        import inventory
        # 20 V / 4,35 A (profil fixe) : tension par pas de 50 mV, courant par pas de 10 mA
        v = (400 << 10) | 435
        self.assertEqual(inventory.decode_pdo(v), {"type": "fixe", "v": 20.0, "a": 4.35, "w": 87.0})
        self.assertIsNone(inventory.decode_pdo(0))

    def test_growth_watch(self):
        import inventory
        g = inventory.GrowthWatch()
        for i in range(12):
            g.hist.setdefault("x", __import__("collections").deque(maxlen=31)).append(
                (i * 60.0, (500 + 60 * i) * 1024**2, "Appli", 42))
            g.hist.setdefault("y", __import__("collections").deque(maxlen=31)).append(
                (i * 60.0, (900 + (30 if i % 2 else 0)) * 1024**2, "Stable", 43))
        names = [a["name"] for a in g.growing()]
        self.assertEqual(names, ["Appli"])

    def test_rates(self):
        import inventory
        self.assertIsNone(inventory.rates(None, {"swapout": 0}, 20))
        r = inventory.rates({"swapout": 0, "x": 5}, {"swapout": 30 * 1024**2, "x": 5}, 30)
        self.assertEqual(r["swapout"], 60 * 1024**2)   # 30 Mo en 30 s = 60 Mo/min

    def test_power_keys_never_keep_serial(self):
        import inventory
        k = inventory._power_keys({"UsbPowerSinkAllocation": 500, "kUSBSerialNumberCurrent": 7, "Name": "x", "Overcurrent Count": 0, "Built-In": True})
        self.assertEqual(k, {"UsbPowerSinkAllocation": 500, "Overcurrent Count": 0})

    def test_usb_devices_from_registry(self):
        import inventory
        fake = [{"idVendor": 1452, "USB Product Name": "iPhone", "USB Vendor Name": "Apple Inc.", "Device Speed": 2,
                 "USB Serial Number": "SECRET", "IORegistryEntryChildren": [{"bInterfaceClass": 6}]},
                {"idVendor": 2, "kUSBProductString": "Hub", "bDeviceClass": 9, "UsbLinkSpeed": 5000000000}]
        old = inventory.services
        inventory.services = lambda *a, **k: fake
        try:
            d = inventory.read_usb_devices()
        finally:
            inventory.services = old
        self.assertEqual(d[0]["name"], "iPhone"); self.assertEqual(d[0]["kind"], "photo / téléphone")
        self.assertEqual(d[0]["speed_bps"], 480e6); self.assertNotIn("SECRET", repr(d))
        self.assertTrue(d[1]["hub"]); self.assertEqual(d[1]["speed_bps"], 5e9)

    def test_external_disks(self):
        import inventory, plistlib
        answers = {
            ("list",): {"AllDisksAndPartitions": [{"DeviceIdentifier": "disk4", "Size": 1000,
                         "Partitions": [{"DeviceIdentifier": "disk4s1", "MountPoint": "/Volumes/T7", "VolumeName": "T7"}]}]},
            ("info", "disk4"): {"MediaName": "Samsung T7", "TotalSize": 1000, "BusProtocol": "USB", "SolidState": True},
            ("info", "disk4s1"): {"TotalSize": 990, "FreeSpace": 400, "FilesystemName": "ExFAT"},
        }
        old = inventory._run
        inventory._run = lambda cmd, timeout=15: plistlib.dumps(answers[("list",) if cmd[1] == "list" else ("info", cmd[-1])])
        try:
            d = inventory.read_external_disks()
        finally:
            inventory._run = old
        self.assertEqual(d, [{"name": "Samsung T7", "size": 1000, "protocol": "USB", "ssd": True,
                              "volumes": [{"name": "T7", "size": 990, "free": 400, "fs": "ExFAT"}]}])


class Light(unittest.TestCase):
    """Auspex reste léger : rien n'est lancé en rafale, et la mémoire gardée est bornée."""

    @unittest.skipUnless(sys.platform == "darwin", "Mac uniquement")
    def test_iokit_matches_ioreg(self):
        import iokit, plistlib
        for cls in ("AppleSmartBattery", "IOBlockStorageDriver"):
            raw = subprocess.run(["/usr/sbin/ioreg", "-r", "-a", "-c", cls], capture_output=True).stdout
            want, got = plistlib.loads(raw) if raw else [], iokit.services(cls)
            self.assertEqual(len(got), len(want), cls)
            for a, b in zip(want, got):
                # ces entrées sont ajoutées par la commande ioreg elle-même
                self.assertEqual({k for k in a if not k.startswith("IO")} - set(b), set(), cls)
        self.assertEqual(iokit.services("ClasseQuiNExistePas"), [])

    def test_hot_loops_launch_nothing(self):
        """La lecture de la batterie et des ports (toutes les 3 s) et du SSD ne crée aucun processus."""
        import hw, inventory
        real = subprocess.Popen
        def refuse(*a, **k):
            raise AssertionError(f"processus lancé : {a[0]}")
        hw._extra_cache["t"] = 0
        subprocess.Popen = refuse
        try:
            hw.read_battery(); hw._plug_signature(); inventory.read_pd_ports()
            inventory.read_disk_io(); inventory.read_typec(); inventory.read_usb_devices()
        finally:
            subprocess.Popen = real

    def test_history_is_small_and_complete(self):
        """Les mesures passées sont allégées, mais gardent tout ce que onSnap lit dans app.js."""
        import server
        st, cfg, hub = server.State(), server.load_config(), server.Hub()
        st.hw, st.inv = {"battery": {"pct": 50}}, {"mem": {}, "blob": "x" * 5000}
        for _ in range(400):
            hub.publish(server.build_snapshot(st, cfg))
        self.assertEqual(len(hub.history), int(re.search(r"const HIST = (\d+)", (WEB / "app.js").read_text()).group(1)))
        self.assertLess(len(hub.history[0]), 1000)
        self.assertIn("blob", hub.latest)
        old = json.loads(hub.history[0])
        src = (WEB / "app.js").read_text(encoding="utf-8").split("function onSnap(s) {", 1)[1].split("\n}", 1)[0]
        for name, obj in (("g", old["gpu"]), ("m", old["mem"]), ("n", old["net"]), ("p", old["power"]),
                          ("gw", old["net"]["gw"]), ("inet", old["net"]["inet"]), (r"s\.cpu", old["cpu"]), (r"s\.temp", old["temp"])):
            for key in re.findall(r"(?<![\w.])" + name + r"\.(\w+)", src):
                self.assertIn(key, obj, f"{name}.{key}")

    def test_wakes_as_soon_as_page_opens(self):
        import pace, threading
        pace._viewers, pace._last_view = 0, 0.0
        self.assertTrue(pace.idle())
        t0, done = time.time(), threading.Event()
        threading.Thread(target=lambda: (pace.sleep(1, 30), done.set()), daemon=True).start()
        time.sleep(0.2)
        pace.wake()
        self.assertTrue(done.wait(2)); self.assertLess(time.time() - t0, 3); self.assertFalse(pace.idle())


class ErrLog(unittest.TestCase):
    """Journal d'erreurs : lisible, sans doublons en rafale, borné en taille."""

    def test_report_and_dedupe(self):
        import errlog
        with tempfile.TemporaryDirectory() as d:
            errlog._path, errlog._seen = Path(d) / "errors.log", {}
            for _ in range(5):
                try:
                    raise ValueError("lecture impossible")
                except ValueError as e:
                    errlog.report("test", e)
            lines = errlog.recent()
            self.assertEqual(len(lines), 1)
            self.assertIn("test · ValueError: lecture impossible", lines[0])
            errlog._path = None


class MemHistory(unittest.TestCase):
    """Mémoire par appli et écritures SSD : moyennes justes, compteur remis à zéro au redémarrage géré."""

    def test_app_mem_and_writes(self):
        import history
        with tempfile.TemporaryDirectory() as d:
            h = history.History(Path(d) / "h.db")
            apps = [{"name": "Safari", "rss": 2 * 1024**3}, {"name": "Mail", "rss": 1024**3}]
            h.feed_apps(apps, {"written": 1000}, {"swapout": 100})
            h.feed_apps(apps, {"written": 1600}, {"swapout": 150})    # +600 écrits, +50 swap
            h.feed_apps(apps, {"written": 200}, {"swapout": 10})      # redémarrage : on repart du compteur
            top = h.app_mem_top(24)
            self.assertEqual(top["samples"], 1)                        # un relevé de mémoire toutes les 5 min
            self.assertEqual(top["items"][0]["name"], "Safari")
            self.assertEqual(top["items"][0]["avg"], 2 * 1024**3)
            w = h.writes(1)[0]
            self.assertEqual((w["ssd"], w["swap"]), (800, 60))


class Web(unittest.TestCase):
    """Interface : syntaxe JavaScript, widgets bien déclarés, traduction."""

    def js_files(self):
        return sorted(WEB.glob("*.js")) + sorted((WEB / "widgets").glob("*.js"))

    @unittest.skipUnless(os.path.exists(JSC), "JavaScriptCore absent (macOS uniquement)")
    def test_js_syntax(self):
        for f in self.js_files():
            r = subprocess.run([JSC, "-e", f"checkSyntax({json.dumps(str(f))})"], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, f"{f.name} : {r.stdout}{r.stderr}")

    @unittest.skipUnless(os.path.exists(JSC), "JavaScriptCore absent (macOS uniquement)")
    def test_hostile_names_are_escaped(self):
        js = re.search(r"^function esc\(s\).*$", (WEB / "app.js").read_text(encoding="utf-8"), re.M).group(0)
        bad = "<img src=x onerror=alert(1)>\"'&"
        out = subprocess.run([JSC, "-e", js + f";print(esc({json.dumps(bad)}))"], capture_output=True, text=True).stdout
        self.assertFalse(set("<>\"'") & set(out), out)

    def test_widgets_declared(self):
        ids = []
        for f in sorted((WEB / "widgets").glob("*.js")):
            src = f.read_text(encoding="utf-8")
            self.assertIn("Auspex.widget(", src, f.name)
            self.assertIn("create(el, api)", src, f.name)
            self.assertNotRegex(src, r"\bfetch\(\s*['\"]https?:", f"{f.name} : pas d'appel vers Internet")
            self.assertNotRegex(src, r"post\(\s*['\"]/api/(trash|empty-trash|uninstall|quit-app|purge|boost|tool)",
                                f"{f.name} : un widget ne modifie pas le Mac")
            ids += re.findall(r'id: "([a-z][a-z0-9-]+)"', src)
            ids += re.findall(r'\["([a-z][a-z0-9-]+)", (?:"|\{)', src)
        self.assertEqual(len(ids), len(set(ids)), "identifiants de widgets en double")

    DETAIL_WIDGETS = ("apps", "cores", "ssd-health", "battery-detail", "net-detail", "mem-detail", "uptime")

    def test_detail_widgets_exist_and_are_bilingual(self):
        """Les 7 widgets détaillés : un fichier chacun, nom et description en français et anglais, sans réseau."""
        for wid in self.DETAIL_WIDGETS:
            f = WEB / "widgets" / (wid + ".js")
            self.assertTrue(f.exists(), f"{wid}.js manquant")
            src = f.read_text(encoding="utf-8")
            self.assertIn(f'id: "{wid}"', src)
            self.assertRegex(src, r"name: \{ fr: \"[^\"]+\", en: \"[^\"]+\" \}", wid)
            self.assertRegex(src, r"description: \{ fr: \"[^\"]+\", en: \"[^\"]+\" \}", wid)
            self.assertNotRegex(src, r"\b(fetch|XMLHttpRequest|WebSocket|eval)\(", f"{wid} : appel interdit")

    def test_detail_widgets_escape_dynamic_text(self):
        """Tout nom venu du Mac (application, interface) passe par api.esc avant d'entrer dans le HTML."""
        src = (WEB / "widgets" / "apps.js").read_text(encoding="utf-8") if (WEB / "widgets" / "apps.js").exists() else ""
        self.assertIn("api.esc(", src)
        for wid in self.DETAIL_WIDGETS:
            f = WEB / "widgets" / (wid + ".js")
            if f.exists():
                self.assertNotRegex(f.read_text(encoding="utf-8"), r"innerHTML\s*=\s*[^;]*\$\{\s*(a|app|s)\.name\s*\}",
                                    f"{wid} : nom non échappé")

    def test_memory_used_excludes_file_cache(self):
        """« Occupés » = applis + réservée + compressée (comme Moniteur d'activité), jamais total - libre : le cache de fichiers se libère seul."""
        js = (WEB / "app.js").read_text(encoding="utf-8")
        self.assertNotRegex(js, r'total\s*-\s*part\("free"\)', "le cache de fichiers est compté comme occupé")
        self.assertRegex(js, r'part\("app"\)\s*\+\s*part\("wired"\)\s*\+\s*part\("compressed"\)')

    def test_no_duplicate_names(self):
        """Deux fonctions du même nom dans app.js : la seconde écrase la première sans aucune erreur."""
        js = (WEB / "app.js").read_text(encoding="utf-8")
        names = re.findall(r"^(?:async )?function ([A-Za-z0-9_]+)|^(?:var|let|const) ([A-Za-z0-9_]+)", js, re.M)
        flat = [a or b for a, b in names]
        self.assertEqual(sorted({n for n in flat if flat.count(n) > 1}), [], "nom défini deux fois")

    def test_touch_id_covers_every_change(self):
        """Chaque route POST qui modifie le Mac demande Touch ID dans l'app (liste SENSITIVE)."""
        srv = (SRC / "server.py").read_text(encoding="utf-8")
        post = set(re.findall(r'path == "(/api/[a-z0-9/_-]+)"', srv.split("def do_POST", 1)[1]))
        sens = set(re.findall(r'"(/api/[a-z0-9/_-]+)":', (WEB / "app.js").read_text(encoding="utf-8").split("SENSITIVE", 1)[1].split("};", 1)[0]))
        harmless = {"/api/checkup/start", "/api/diag/reveal", "/api/folder/reveal", "/api/open-settings",
                    "/api/reveal", "/api/scan", "/api/speedtest", "/api/updates/open", "/api/growth/measure"}   # lire, montrer ou ouvrir : rien ne change
        self.assertTrue(post, "routes POST introuvables")
        self.assertEqual(post - sens - harmless, set(), "route qui modifie le Mac sans Touch ID")

    def test_i18n_dictionary(self):
        src = (WEB / "i18n.js").read_text(encoding="utf-8")
        self.assertNotRegex(src, r'":\s*""', "traduction vide")


class Privacy(unittest.TestCase):
    """Aucune donnée personnelle dans le dépôt."""

    PATTERNS = [r"/Users/[A-Za-z]", r"[A-Za-z0-9._%+-]+@(?!example\.invalid|users\.noreply\.github\.com)[A-Za-z0-9.-]+\.(com|fr|net|org)\b",
                r"\b(?:[0-9A-F]{2}:){5}[0-9A-F]{2}\b", r"Mac\d{2},\d"]

    def tracked(self):
        try:
            out = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
        except (OSError, subprocess.CalledProcessError):
            out = [str(p.relative_to(ROOT)) for p in ROOT.rglob("*") if p.is_file() and ".git" not in p.parts]
        return [ROOT / f for f in out if not f.endswith((".png", ".icns")) and not f.startswith("tests/")]

    def test_no_personal_data(self):
        for f in self.tracked():
            try:
                text = f.read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                continue
            for pat in self.PATTERNS:
                m = re.search(pat, text)
                self.assertIsNone(m, f"{f.relative_to(ROOT)} : « {m.group(0) if m else ''} »")


class Colors(unittest.TestCase):
    """Auspex 6.0 : les couleurs ne s'écrivent que dans web/tokens.css (couleurs système de macOS, clair et sombre)."""

    # Seules exceptions, justifiées : les pastilles de Réglages doivent montrer chaque accent avant de l'appliquer
    # (table ACCENTS d'app.js), et le mélange d'une couleur personnalisée avec le blanc ou le noir (mixHex).
    ALLOWED = {"app.js": re.compile(r'^\s*(const ACCENTS = \{|[a-z]+: \["#[0-9A-F]{6}", "#[0-9A-F]{6}"\]|.*mixHex\()')}
    COLOR = re.compile(r'#[0-9a-fA-F]{3,8}\b(?![-\w])|\brgba?\(\s*\d|\bhsla?\(\s*\d|\bcolor\(srgb')

    def test_no_hardcoded_colors(self):
        files = [f for f in sorted(WEB.rglob("*")) if f.suffix in (".css", ".js") and f.name != "tokens.css"]
        self.assertTrue(any(f.name == "app.css" for f in files))
        bad = []
        for f in files:
            allow = self.ALLOWED.get(f.name)
            for n, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
                code = re.sub(r"/\*.*?\*/|^\s*//.*$", "", line)
                if self.COLOR.search(code) and not (allow and allow.search(line)):
                    bad.append(f"{f.relative_to(WEB)}:{n}: {line.strip()[:90]}")
        self.assertEqual(bad, [], "couleur écrite en dur hors de tokens.css")

    def test_html_has_no_inline_colors(self):
        html = (WEB / "index.html").read_text(encoding="utf-8")
        self.assertIsNone(self.COLOR.search(html))

    def test_tokens_cover_both_schemes(self):
        css = (WEB / "tokens.css").read_text(encoding="utf-8")
        light = css.split(':root[data-scheme="dark"]')[0]
        dark = css.split(':root[data-scheme="dark"]')[1].split("}")[0]
        for name in ("--blue", "--green", "--orange", "--red", "--purple", "--bg", "--panel", "--ink", "--ink-2", "--ink-3", "--line"):
            self.assertIn(name + ":", light, name)
            self.assertIn(name + ":", dark, name)


class StorageTargets(unittest.TestCase):
    NEW = ("Library/Developer/Xcode/iOS DeviceSupport", "Library/iTunes/iPhone Software Updates")

    def test_new_folders_listed_and_auto_clean(self):
        import actions, care
        listed = {rel for rel, _, _ in actions.DEV_CACHES}
        for rel in self.NEW:
            self.assertIn(rel, listed)
            self.assertIn(rel, care.DEV_SAFE)

    def test_auto_clean_stays_in_home(self):
        import actions, care
        for rel in care.DEV_SAFE:
            self.assertFalse(rel.startswith(("/", "..")), rel)
            self.assertNotIn("..", Path(rel).parts, rel)
        self.assertFalse(actions.safe_target(Path("/System/Volumes/Preboot")))
        self.assertFalse(actions.safe_target(actions.HOME))


class Analyse(unittest.TestCase):
    """Faux dossier personnel : l'analyse trouve chaque fichier, au bon poids, et garde une copie des doublons."""

    def test_one_list_with_right_sizes(self):
        code = """
import json, sys
import actions
actions.list_gui_apps = lambda: [{"id": "com.open.app", "name": "Ouverte"}]
actions.unused_apps = lambda *a: []
s = actions.Scanner(); s.running = True; s._run()
r = s.result
assert r, s.step
got = [dict(i, key=c["key"], ok=bool(s.resolve(i["id"], True))) for c in r["categories"] for i in c["items"]]
print(json.dumps(got))
"""
        mb = 1024 ** 2
        with tempfile.TemporaryDirectory() as t:
            home = Path(t).resolve()
            sup = "Library/Application Support/"
            files = {"Downloads/app.dmg": 5, "Projets/gros.bin": 120, "Documents/a.bin": 3, "Documents/b.bin": 3,
                     "Documents/grand1.mov": 110, "Documents/grand2.mov": 110,
                     "Library/Caches/com.ferme.app/x": 4, "Library/Caches/com.open.app/x": 4, "Library/Caches/com.apple.x/x": 4,
                     sup + "Fermee/Cache/x": 6, sup + "Ouverte/Cache/x": 6, "Library/Logs/Auspex/x": 2,
                     sup + "com.apple.wallpaper/aerials/videos/v.mov": 7}
            for rel, n in files.items():
                p = home / rel
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes((rel if n not in (3, 110) else "x").encode()[:1] * (n * mb))
            out = subprocess.run([sys.executable, "-B", "-c", code], cwd=SRC, env={**os.environ, "HOME": str(home)},
                                 capture_output=True, text=True, timeout=120)
            self.assertEqual(out.returncode, 0, out.stderr)
            got = {i["path"]: i for i in json.loads(out.stdout)}
            for rel, n in files.items():
                self.assertTrue((home / rel).exists(), "l'analyse ne touche à rien")
            want = {"~/Downloads/app.dmg": 5, "~/Projets/gros.bin": 120, "~/Library/Caches/com.ferme.app": 4,
                    "~/" + sup + "Fermee/Cache": 6, "~/" + sup + "com.apple.wallpaper/aerials/videos/v.mov": 7}
            for path, n in want.items():
                self.assertTrue(got[path]["ok"], path)
                self.assertAlmostEqual(got[path]["size"] / mb, n, delta=0.1, msg=path)
            for path in ("~/Library/Caches/com.open.app", "~/" + sup + "Ouverte/Cache"):
                self.assertFalse(got[path]["ok"], "cache d'une appli ouverte : " + path)
            self.assertNotIn("~/Library/Caches/com.apple.x", got)
            self.assertNotIn("~/Library/Logs/Auspex", got)
            for pair in (("a.bin", "b.bin"), ("grand1.mov", "grand2.mov")):
                listed = [f for f in pair if "~/Documents/" + f in got]
                self.assertEqual(len(listed), 1, "une copie reste toujours hors de la liste")


class Memory(unittest.TestCase):
    @unittest.skipUnless(sys.platform == "darwin", "Mac uniquement")
    def test_footprint_matches_top(self):
        import actions
        with subprocess.Popen([sys.executable, "-c", "x=bytearray(b'1')*(200<<20);print(1,flush=True);input()"],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE) as p:
            p.stdout.readline()
            got = actions.footprint(p.pid) / 1024 ** 2
            top = subprocess.run(["/usr/bin/top", "-l", "1", "-pid", str(p.pid), "-stats", "mem"],
                                 capture_output=True, text=True).stdout.split()[-1]
            p.communicate(b"\n")
        self.assertAlmostEqual(got, float(re.sub(r"[^0-9.]", "", top)), delta=5)


class Dupes(unittest.TestCase):
    """Doublons : seulement des fichiers identiques, seuil réglable, empreintes mémorisées."""

    CODE = """
import json, sys, os, time
from pathlib import Path
import dupes
dupes.configure(min_bytes=int(sys.argv[1]), cache=Path(sys.argv[2]))
calls = []
orig = dupes._full
dupes._full = lambda p, d, gentle=False: (calls.append(p.name), orig(p, d, gentle))[1]
g = dupes.find_groups()
print(json.dumps({"groups": [[f["name"] for f in x["files"]] for x in g],
                  "keep": [sum(f["keep"] for f in x["files"]) for x in g], "full": sorted(calls)}))
"""

    def run_code(self, home, min_bytes, cache):
        out = subprocess.run([sys.executable, "-B", "-c", self.CODE, str(min_bytes), str(cache)], cwd=SRC,
                             env={**os.environ, "HOME": str(home)}, capture_output=True, text=True, timeout=60)
        self.assertEqual(out.returncode, 0, out.stderr)
        return json.loads(out.stdout)

    def test_exact_only_threshold_and_cache(self):
        kb = 1024
        with tempfile.TemporaryDirectory() as t:
            home = Path(t).resolve()
            cache = home / "cache.json"
            files = {"Documents/a.bin": (b"A", 300), "Documents/b.bin": (b"A", 300),            # identiques
                     "Documents/c.bin": (b"C", 300),                                           # même taille, autre contenu
                     "Pictures/p1.jpg": (b"P", 150), "Downloads/p2.jpg": (b"P", 150),         # petits : seuil
                     "Pictures/Photos Library.photoslibrary/o1.jpg": (b"Z", 300),             # photothèque : jamais
                     "Pictures/Photos Library.photoslibrary/o2.jpg": (b"Z", 300)}
            for rel, (c, n) in files.items():
                p = home / rel
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(c * (n * kb))
            r = self.run_code(home, 1024 * kb, cache)
            self.assertEqual(r["groups"], [], "sous 1 Mo : rien")
            r = self.run_code(home, 100 * kb, cache)
            names = sorted(sorted(g) for g in r["groups"])
            self.assertEqual(names, [["a.bin", "b.bin"], ["p1.jpg", "p2.jpg"]])
            self.assertEqual(r["keep"], [1, 1], "une copie gardée par groupe")
            self.assertNotIn("c.bin", sum(r["groups"], []), "même taille mais contenu différent")
            self.assertFalse(any(n.startswith("o") for n in sum(r["groups"], [])), "photothèque ignorée")
            r2 = self.run_code(home, 100 * kb, cache)
            self.assertEqual(r2["full"], [], "deuxième passage : empreintes relues depuis la mémoire")
            self.assertEqual(sorted(sorted(g) for g in r2["groups"]), names)
            (home / "Documents/b.bin").write_bytes(b"B" * (300 * kb))
            r3 = self.run_code(home, 100 * kb, cache)
            self.assertEqual([sorted(g) for g in r3["groups"]], [["p1.jpg", "p2.jpg"]], "fichier modifié : plus en doublon")

    def test_settings_validated(self):
        import settings
        c = settings.clean({"dupes_min_kb": 100, "auto_dupes_days": 7})
        self.assertEqual((c["dupes_min_kb"], c["auto_dupes_days"]), (100, 7))
        c = settings.clean({"dupes_min_kb": 3, "auto_dupes_days": True})
        self.assertNotIn("dupes_min_kb", c)
        self.assertNotIn("auto_dupes_days", c)
        self.assertEqual((settings.DEFAULTS["dupes_min_kb"], settings.DEFAULTS["auto_dupes_days"]), (1024, 1))

    def test_background_job_is_gentle(self):
        src = (SRC / "dupes.py").read_text(encoding="utf-8")
        self.assertIn("gentle", src)
        srv = (SRC / "server.py").read_text(encoding="utf-8")
        self.assertIn("def dupes_loop", srv)
        self.assertIn("pace.idle()", srv.split("def dupes_loop")[1].split("\ndef ")[0])


class EnergyShare(unittest.TestCase):
    def test_share_adds_up(self):
        import history
        h = history.History.__new__(history.History)
        import sqlite3, threading
        h.db = sqlite3.connect(":memory:", check_same_thread=False)
        h.lock = threading.RLock()
        h.db.execute("CREATE TABLE energy (ts INTEGER, name TEXT, power REAL, cpu REAL)")
        now = int(time.time())
        h.db.executemany("INSERT INTO energy VALUES (?,?,?,?)",
                         [(now - i, n, p, 1.0) for i in range(3) for n, p in (("A", 60.0), ("B", 30.0), ("C", 10.0))])
        r = h.energy_top(24)
        self.assertEqual([i["name"] for i in r["items"]], ["A", "B", "C"])
        self.assertEqual([i["share_pct"] for i in r["items"]], [60, 30, 10])


class PhotosMessages(unittest.TestCase):
    def test_media_measured_or_bounded(self):
        import care
        r = care.system_space(None)
        m = r["media"]
        for k in ("photos", "messages"):
            self.assertIn(k, m)
            self.assertTrue(m[k] is None or m[k] >= 0)
        if m["photos"] is None or m["messages"] is None:
            self.assertGreaterEqual(m["hidden_max"], 0)

    def test_photos_button_only_opens_app(self):
        src = (SRC / "server.py").read_text()
        self.assertIn('"photos"', src)
        self.assertNotIn("Photos Library.photoslibrary", src + (SRC / "care.py").read_text().split("def system_space")[0])


class CheckupFix(unittest.TestCase):
    def test_each_alert_has_a_fix(self):
        import checkup
        for title, kind in (("Espace libre", "clean"), ("Protections de macOS", "tool"),
                            ("Saturation de la mémoire", "go"), ("Plantages et redémarrages (30 j)", "go"),
                            ("Coupures (7 j)", "go"), ("Time Machine", "open"), ("Mises à jour de macOS", "open")):
            self.assertEqual(checkup.fix_for(title)["kind"], kind, title)
        self.assertIsNone(checkup.fix_for("Usure"))

    def test_stale(self):
        import checkup
        now = 1_000_000
        self.assertTrue(checkup.is_stale(None, now - 10, now))
        self.assertTrue(checkup.is_stale(now - 90_000, now - 200_000, now))   # plus d'un jour
        self.assertTrue(checkup.is_stale(now - 600, now - 300, now))          # avant le redémarrage
        self.assertFalse(checkup.is_stale(now - 600, now - 3600, now))

    def test_firewall_tool_and_auth(self):
        src = (SRC / "actions.py").read_text()
        self.assertIn("socketfilterfw --setglobalstate on", src)
        self.assertIn('"/api/tool"', (WEB / "app.js").read_text().split("async function post")[0])


class BatteryHealth(unittest.TestCase):
    """La capacité maximale affichée doit être celle de Réglages Système, jamais la clé MaxCapacity (toujours 100)."""

    def test_uses_apple_value_first(self):
        import hw
        self.assertEqual(hw.apple_health_pct(85, 3725, 4382), 85)

    def test_fallback_nominal_over_design(self):
        import hw
        self.assertEqual(hw.apple_health_pct(None, 3725, 4382), 85)    # MacBook Air : brut 82,3 %, Apple 85 %
        self.assertEqual(hw.apple_health_pct(None, 9999, 5103), 100)   # jamais au-dessus de 100

    def test_never_reads_max_capacity_key(self):
        src = (SRC / "hw.py").read_text()
        self.assertNotIn('d.get("MaxCapacity")', src)
        import hw
        self.assertIsNone(hw.apple_health_pct(None, None, 4382))


if __name__ == "__main__":
    unittest.main(verbosity=2)
