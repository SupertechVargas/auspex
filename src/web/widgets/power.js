/* Widget « Consommation » : vumètre à LED (0 à 35 W) avec mémoire de crête, et détail par bloc de la puce. */
"use strict";
Auspex.widget({
  id: "power", name: { fr: "Consommation", en: "Power draw" }, go: "power",
  description: { fr: "Ce que le Mac consomme, sur un vumètre à LED, et la part du CPU, du GPU et de la RAM.", en: "What the Mac draws, on an LED meter, with the CPU, GPU and RAM share." },
  size: "s",
  create(el, api) {
    el.innerHTML = `<div class="wt-pow"><div class="wx-big"><span data-r="w">—</span> <small>W</small></div>
      <div data-r="leds"></div><div class="wx-sub" data-r="sub"></div><div class="wt-parts" data-r="parts"></div></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    const leds = api.ui.leds(r("leds"), { n: 28 });
    const w = api.ui.num(r("w"), v => api.fmt.nf(v, v < 10 ? 1 : 0));
    const parts = [["CPU", "cpu", "cobalt"], ["GPU", "gpu", "gpu"], ["RAM", "ram", "teal"], ["ANE", "ane", "amber"]];
    r("parts").innerHTML = parts.map(([l, k]) => `<div><span>${l}</span><div data-p="${k}"></div><b data-v="${k}">—</b></div>`).join("");
    const bars = Object.fromEntries(parts.map(([, k]) => [k, api.ui.bar(el.querySelector(`[data-p="${k}"]`), { thin: true })]));
    return {
      update(s) {
        const p = s.power, b = (s.hw && s.hw.battery) || {};
        w.set(p.sys); leds.set(p.sys == null ? null : p.sys / 35);
        r("sub").textContent = p.plugged ? `${api.t({ fr: "Branché, entrée", en: "Plugged in, input" })} ${api.fmt.W(p.dc_in)}`
          : b.min_to_empty ? `${api.t({ fr: "Sur batterie, encore", en: "On battery," })} ${api.fmt.min(b.min_to_empty)}` : api.t({ fr: "Sur batterie", en: "On battery" });
        const max = Math.max(2, ...parts.map(([, k]) => p[k] || 0));
        for (const [, k, c] of parts) { bars[k].set((p[k] || 0) / max, `var(--${c})`); el.querySelector(`[data-v="${k}"]`).textContent = p[k] == null ? "—" : api.fmt.nf(p[k], 2) + " W"; }
      },
    };
  },
});
