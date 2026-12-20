/* Widget « Mémoire en détail » : RAM, swap, pression, mémoire graphique et écriture du swap sur le SSD. */
"use strict";
Auspex.widget({
  id: "mem-detail", name: { fr: "Mémoire en détail", en: "Memory in detail" }, go: "memory",
  description: { fr: "RAM, swap, pression, mémoire graphique et ce que le Mac écrit sur le SSD faute de place.", en: "RAM, swap, pressure, graphics memory and what the Mac writes to the SSD for lack of room." },
  sizes: ["l", "xl"], size: "l",
  create(el, api) {
    const row = (k, fr, en) => `<div class="wx-line"><span>${api.t({ fr, en })}</span><b data-r="${k}">—</b></div>`;
    el.innerHTML = `<div class="wd-list">${row("ram", "RAM", "RAM")}<div data-r="rb"></div>${row("swap", "Swap", "Swap")}<div data-r="sb"></div>
      ${row("press", "Pression", "Pressure")}${row("gpu", "Mémoire graphique", "Graphics memory")}${row("out", "Swap écrit", "Swap written")}</div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    const rb = api.ui.bar(r("rb"), { thin: true }), sb = api.ui.bar(r("sb"), { thin: true });
    return {
      update(s) {
        const m = s.mem || {}, g = s.gpu || {}, rates = s.inv && s.inv.mem && s.inv.mem.rates;
        r("ram").textContent = `${api.fmt.bytes(m.used)} / ${api.fmt.bytes(m.total, 0)}`; rb.set(m.total ? m.used / m.total : 0, "var(--cobalt)");
        r("swap").textContent = m.swap_total ? `${api.fmt.bytes(m.swap_used)} / ${api.fmt.bytes(m.swap_total, 0)}` : "—"; sb.set(m.swap_total ? m.swap_used / m.swap_total : 0, "var(--amber)");
        const lv = m.pressure_level ?? 0;
        r("press").textContent = m.pressure_pct == null ? "—" : `${api.fmt.nf(m.pressure_pct)} % · ${[api.t({ fr: "normale", en: "normal" }), api.t({ fr: "élevée", en: "high" }), api.t({ fr: "critique", en: "critical" })][lv]}`;
        r("gpu").textContent = g.mem_used == null ? "—" : `${api.fmt.bytes(g.mem_used)}${g.mem_alloc ? " / " + api.fmt.bytes(g.mem_alloc) : ""}`;
        r("out").textContent = rates && rates.swapout != null ? `${api.fmt.bytes(rates.swapout)}/min` : "—";
      },
    };
  },
});
