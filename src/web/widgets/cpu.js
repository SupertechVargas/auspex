/* Widget « Processeur » : charge globale sur un cadran, et une barre par cœur (E et P). */
"use strict";
Auspex.widget({
  id: "cpu", name: { fr: "Processeur", en: "Processor" }, go: "energy",
  description: { fr: "Charge du processeur en direct et une barre par cœur, efficacité (E) et performance (P).", en: "Live CPU load and one bar per core, efficiency (E) and performance (P)." },
  size: "m",
  create(el, api) {
    el.innerHTML = `<div class="wx-split"><div class="wx-gauge"></div>
      <div class="wx-side wt-cores"><div class="wt-tiers"></div><div class="wt-bars"></div></div></div>`;
    const dial = api.ui.dial(el.querySelector(".wx-gauge"), { min: 0, max: 100, step: 10, labelEvery: 5, unit: api.t({ fr: "charge", en: "load" }), fmt: v => Math.round(v) + " %", color: () => "var(--cobalt)" });
    const tiersEl = el.querySelector(".wt-tiers"), barsEl = el.querySelector(".wt-bars");
    let bars = [];
    return {
      update(s) {
        dial.set(s.cpu.usage == null ? null : s.cpu.usage * 100);
        const tiers = s.cpu.tiers || [];
        const n = tiers.reduce((a, t) => a + t.cores.length, 0);
        if (bars.length !== n) {
          barsEl.innerHTML = tiers.map(t => t.cores.map((_, i) => `<i class="t-${api.esc(t.label)}" title="${api.esc(t.label)}${i + 1}"><b></b></i>`).join("")).join("");
          bars = [...barsEl.querySelectorAll("b")];
        }
        let k = 0;
        for (const t of tiers) for (const c of t.cores) { const b = bars[k++]; if (b) b.style.height = Math.max(2, (c.u || 0) * 100) + "%"; }
        tiersEl.innerHTML = tiers.map(t => `<span><b class="t-${api.esc(t.label)}">${api.esc(t.label)}</b> ${api.fmt.nf(t.freq)} MHz</span>`).join("");
        api.meta(tiers.length ? `${n} ${api.t({ fr: "cœurs", en: "cores" })}` : "");
      },
    };
  },
});
