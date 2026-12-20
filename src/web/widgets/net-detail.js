/* Widget « Réseau en détail » : débits, latences de la box et d'Internet, pertes, courbe de latence. */
"use strict";
Auspex.widget({
  id: "net-detail", name: { fr: "Réseau en détail", en: "Network in detail" }, go: "network",
  description: { fr: "Débits, latence de la box et d'Internet, instabilité, pertes et interface.", en: "Throughput, router and Internet latency, jitter, loss and interface." },
  sizes: ["l", "xl"], size: "l",
  create(el, api) {
    const row = (k, fr, en) => `<div class="wx-line"><span>${api.t({ fr, en })}</span><b data-r="${k}">—</b></div>`;
    el.innerHTML = `<div class="wt-net"><div class="wd-list wd-fit">${row("io", "Débit ↓ / ↑", "Rate ↓ / ↑")}${row("gw", "Box", "Router")}${row("inet", "Internet", "Internet")}${row("jit", "Instabilité", "Jitter")}${row("loss", "Pertes", "Loss")}</div>
      <canvas class="wx-chart"></canvas></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    const ch = api.ui.chart(el.querySelector("canvas"), [{ key: "gw", color: "teal" }, { key: "inet", color: "cobalt", fill: 1 }], { min: 0, span: 20, axis: false, points: 180 });
    const ms = v => v == null ? "—" : `${api.fmt.nf(v)} ms`;
    return {
      update(s) {
        const n = s.net || {}, gw = n.gw || {}, inet = n.inet || {};
        r("io").textContent = `${api.fmt.rate(n.in_bps)} / ${api.fmt.rate(n.out_bps)}`;
        r("gw").textContent = ms(gw.ms); r("inet").textContent = ms(inet.ms);
        r("jit").textContent = inet.jitter_ms == null ? "—" : `${api.fmt.nf(inet.jitter_ms, 1)} ms`;
        r("loss").textContent = inet.loss_pct == null ? "—" : `${api.fmt.nf(inet.loss_pct, 1)} %`;
        api.meta(n.iface || "");
      },
      destroy() { ch.destroy(); },
    };
  },
});
