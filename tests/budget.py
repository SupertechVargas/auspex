"""
Budget d'Auspex : lance un serveur de test sans fenêtre, attend qu'il passe en veille,
puis mesure pendant 60 s la mémoire et le processeur du moteur et de ses capteurs.
Échoue si Auspex dépasse son budget (care.BUDGET). macOS uniquement. Durée : environ 2 min.

    python3 tests/budget.py [dossier_du_code]
"""
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "src"
sys.path.insert(0, str(SRC))
import care  # noqa: E402

PORT = 8767


def tree(pid: int) -> dict:
    out = subprocess.run(["/bin/ps", "-axo", "pid=,ppid=,rss=,time="], capture_output=True, text=True).stdout
    rows = {}
    for ln in out.split("\n"):
        p = ln.split()
        if len(p) == 4:
            rows[int(p[0])] = (int(p[1]), int(p[2]) * 1024, care._cpu_secs(p[3]))
    mine = {pid} | {k for k, v in rows.items() if v[0] == pid}
    return {k: rows[k] for k in mine if k in rows}


def main():
    env = dict(os.environ, AUSPEX_TOKEN="budgettoken_abcdefghijklmnopqrstuvwxyz012")
    srv = subprocess.Popen([sys.executable, "-I", "-B", str(SRC / "server.py"), "--port", str(PORT), "--no-browser"],
                           env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(60):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/ping", timeout=1)
                break
            except OSError:
                time.sleep(0.5)
        time.sleep(40)                       # démarrage + passage en veille (15 s sans fenêtre)
        a, t0 = tree(srv.pid), time.time()
        time.sleep(60)
        b, t1 = tree(srv.pid), time.time()
        cpu = sum(b[k][2] - a[k][2] for k in b if k in a) / (t1 - t0) * 100
        rss = sum(v[1] for v in b.values())
        print(f"Veille : {cpu:.2f} % d'un cœur (budget {care.BUDGET['cpu_pct_idle']} %), "
              f"{rss / 1024**2:.0f} Mo (budget {care.BUDGET['rss_mb']} Mo), {len(b)} processus")
        ok = cpu <= care.BUDGET["cpu_pct_idle"] and rss <= care.BUDGET["rss_mb"] * 1024 ** 2
        print("OK" if ok else "BUDGET DÉPASSÉ")
        return 0 if ok else 1
    finally:
        srv.terminate()
        srv.wait(10)


if __name__ == "__main__":
    sys.exit(main())
