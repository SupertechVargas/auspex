/* Widget « GPU » : anneau violet, fréquence, mémoire graphique et courbe à grande taille. */
"use strict";
Auspex.widget({
  id: "gpu", name: { fr: "Carte graphique (GPU)", en: "Graphics (GPU)" }, go: "energy",
  description: { fr: "Charge du GPU sur un anneau, sa fréquence et la mémoire qu'il utilise.", en: "GPU load on a ring, its frequency and the memory it uses." },
  size: "s",
  create(el, api) {
    el.innerHTML = `<div class="wx-split"><div class="wx-gauge wt-gpu"></div>
      <div class="wx-side"><div class="wx-big" data-r="f">—</div><div class="wx-sub" data-r="fs"></div>
      <div class="wx-sub" data-r="m"></div><canvas class="wx-chart wx-tall"></canvas></div></div>`;
    const ring = api.ui.ring(el.querySelector(".wx-gauge"), { sub: "GPU" });
    const ch = api.ui.chart(el.querySelector("canvas"), [{ key: "gpu", color: "gpu", fill: 1 }], { min: 0, max: 100, axis: false, points: 120 });
    const r = k => el.querySelector(`[data-r="${k}"]`);
    return {
      update(s) {
        const g = s.gpu;
        ring.set(g.usage, "var(--gpu)");
        r("f").textContent = api.fmt.nf(g.freq) + " MHz";
        r("fs").textContent = api.t({ fr: "sur ", en: "of " }) + api.fmt.nf(g.fmax) + " MHz";
        r("m").textContent = api.t({ fr: "Mémoire : ", en: "Memory: " }) + api.fmt.bytes(g.mem_used);
        api.meta(s.soc.gpu_cores ? `${s.soc.gpu_cores} ${api.t({ fr: "cœurs", en: "cores" })}` : "");
      },
      destroy() { ch.destroy(); },
    };
  },
});
