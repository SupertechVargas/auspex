/* Widget « Mémoire » : anneau de pression (l'indicateur fiable sur Mac), RAM et swap. */
"use strict";
Auspex.widget({
  id: "memory", name: { fr: "Mémoire", en: "Memory" }, go: "memory",
  description: { fr: "Pression mémoire sur un anneau, RAM utilisée et swap.", en: "Memory pressure ring, RAM in use and swap." },
  size: "s",
  create(el, api) {
    el.innerHTML = `<div class="wx-split"><div class="wx-gauge"></div>
      <div class="wx-side"><div class="wx-line"><span>RAM</span><b data-r="ram">—</b></div><div data-r="rb"></div>
      <div class="wx-line"><span>Swap</span><b data-r="swap">—</b></div><div data-r="sb"></div>
      <canvas class="wx-chart wx-tall"></canvas></div></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    const ring = api.ui.ring(el.querySelector(".wx-gauge"), { sub: api.t({ fr: "pression", en: "pressure" }) });
    const rb = api.ui.bar(r("rb")), sb = api.ui.bar(r("sb"), { thin: true });
    const ch = api.ui.chart(el.querySelector("canvas"), [{ key: "press", color: "cobalt", fill: 1 }, { key: "swapp", color: "amber" }], { min: 0, max: 100, axis: false, points: 180 });
    const GiB = 1024 ** 3;
    return {
      update(s) {
        const m = s.mem, lvl = m.pressure_level ?? 0;
        ring.set(m.pressure_pct == null ? null : m.pressure_pct / 100, ["var(--teal)", "var(--amber)", "var(--red)"][lvl]);
        r("ram").textContent = `${api.fmt.nf(m.used / GiB, 1)} / ${api.fmt.nf(m.total / GiB)} ${api.fmt.GB}`;
        rb.set(m.total ? m.used / m.total : 0, "var(--cobalt)");
        r("swap").textContent = `${api.fmt.nf(m.swap_used / GiB, 1)} ${api.fmt.GB}`;
        sb.set(m.swap_total ? m.swap_used / m.swap_total : 0, "var(--amber)");
        api.meta([api.t({ fr: "Normale", en: "Normal" }), api.t({ fr: "Élevée", en: "High" }), api.t({ fr: "Critique", en: "Critical" })][lvl]);
      },
      destroy() { ch.destroy(); },
    };
  },
});
