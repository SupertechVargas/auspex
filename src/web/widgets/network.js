/* Widget « Débit » : téléchargement et envoi en direct, courbe des 5 dernières minutes. */
"use strict";
Auspex.widget({
  id: "network", name: { fr: "Débit réseau", en: "Network traffic" }, go: "network",
  description: { fr: "Ce que le Mac reçoit et envoie, seconde par seconde.", en: "What the Mac receives and sends, second by second." },
  size: "m",
  create(el, api) {
    el.innerHTML = `<div class="wt-net"><div class="wt-net-v"><span class="wt-in">↓ <b data-r="in">—</b></span><span class="wt-out">↑ <b data-r="out">—</b></span></div>
      <canvas class="wx-chart"></canvas></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    const ch = api.ui.chart(el.querySelector("canvas"), [{ key: "nin", color: "cobalt", fill: 1 }, { key: "nout", color: "amber" }], { min: 0, span: 1e4, axis: false, points: 180 });
    return {
      update(s) { r("in").textContent = api.fmt.rate(s.net.in_bps); r("out").textContent = api.fmt.rate(s.net.out_bps); api.meta(s.net.iface || ""); },
      destroy() { ch.destroy(); },
    };
  },
});
