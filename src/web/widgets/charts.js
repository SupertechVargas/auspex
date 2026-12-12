/* Widgets « Charge » et « Températures » : courbes défilantes des 5 dernières minutes. */
"use strict";
for (const [id, name, desc, series, opts] of [
  ["chart-load", { fr: "Charge sur 5 minutes", en: "Load, last 5 minutes" }, { fr: "Courbe de charge du CPU et du GPU.", en: "CPU and GPU load curve." },
    [{ key: "cpu", color: "cobalt", fill: 1 }, { key: "gpu", color: "gpu" }], { min: 0, max: 100, unit: " %" }],
  ["chart-temp", { fr: "Températures sur 5 minutes", en: "Temperatures, last 5 minutes" }, { fr: "Courbe des températures du CPU et du GPU.", en: "CPU and GPU temperature curve." },
    [{ key: "tcpu", color: "cobalt", fill: 1 }, { key: "tgpu", color: "gpu" }], { span: 10, unit: " °C" }],
]) {
  Auspex.widget({
    id, name, description: desc, sizes: ["m", "l", "xl", "full"], size: "m", go: "history",
    create(el, api) {
      el.innerHTML = `<div class="wt-chart"><canvas class="wx-chart"></canvas></div>`;
      api.meta("CPU · GPU");
      const ch = api.ui.chart(el.querySelector("canvas"), series, { ...opts, fmt: v => api.fmt.nf(v) + opts.unit });
      return { destroy() { ch.destroy(); } };
    },
  });
}
