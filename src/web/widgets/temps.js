/* Widgets « Température du processeur » et « Température du GPU » : cadran gradué 20–110 °C,
 * couleur selon les seuils d'alerte réglés dans Réglages → Alertes. */
"use strict";
for (const [id, key, hist, name, th] of [
  ["temp-cpu", "cpu", "tcpu", { fr: "Température du processeur", en: "CPU temperature" }, "cpu_temp"],
  ["temp-gpu", "gpu", "tgpu", { fr: "Température du GPU", en: "GPU temperature" }, "gpu_temp"],
]) {
  Auspex.widget({
    id, name, go: "energy",
    description: { fr: "Cadran de 20 à 110 °C, vert, orange ou rouge selon tes seuils d'alerte.", en: "20–110 °C dial, green, orange or red against your alert thresholds." },
    sizes: ["s", "m", "l"], size: "s",
    create(el, api) {
      el.innerHTML = `<div class="wx-split"><div class="wx-gauge"></div>
        <dl class="wx-side wx-stats"><dt>${api.t({ fr: "Maxi 5 min", en: "5 min max" })}</dt><dd data-r="max">—</dd>
        <dt>${api.t({ fr: "Moyenne", en: "Average" })}</dt><dd data-r="avg">—</dd>
        <dt>${api.t({ fr: "Seuils", en: "Thresholds" })}</dt><dd data-r="th">—</dd></dl></div>`;
      let lim = [85, 100];
      const col = v => v == null ? "var(--ink-3)" : v < lim[0] ? "var(--teal)" : v < lim[1] ? "var(--amber)" : "var(--red)";
      const dial = api.ui.dial(el.querySelector(".wx-gauge"), { min: 20, max: 110, step: 10, labelEvery: 3, unit: "°C", fmt: v => Math.round(v) + "°", color: col });
      const r = k => el.querySelector(`[data-r="${k}"]`);
      return {
        update(s) {
          if (s.th && s.th[th]) lim = s.th[th];
          dial.set(s.temp[key]);
          const h = (api.history(hist) || []).filter(v => v != null);
          r("max").textContent = h.length ? api.fmt.nf(Math.max(...h)) + " °C" : "—";
          r("avg").textContent = h.length ? api.fmt.nf(h.reduce((a, b) => a + b, 0) / h.length) + " °C" : "—";
          r("th").textContent = `${lim[0]} / ${lim[1]} °C`;
        },
      };
    },
  });
}
