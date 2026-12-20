/* Widget « Batterie en détail » : santé, cycles, capacité réelle, puissance instantanée et chargeur. */
"use strict";
Auspex.widget({
  id: "battery-detail", name: { fr: "Batterie en détail", en: "Battery in detail" }, go: "energy",
  description: { fr: "Santé, cycles, capacité en Wh, puissance en cours et chargeur branché.", en: "Health, cycles, capacity in Wh, live power and the connected charger." },
  sizes: ["l", "xl"], size: "l",
  create(el, api) {
    const row = (k, fr, en) => `<div class="wx-line"><span>${api.t({ fr, en })}</span><b data-r="${k}">—</b></div>`;
    el.innerHTML = `<div class="wd-list">${row("pct", "Charge", "Charge")}<div data-r="pb"></div>${row("health", "Santé", "Health")}${row("cycles", "Cycles", "Cycles")}
      ${row("wh", "Capacité réelle", "Actual capacity")}${row("w", "Puissance", "Power")}${row("ad", "Chargeur", "Charger")}${row("t", "Temps", "Time")}
      <div class="wx-sub" data-r="note"></div></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    const pb = api.ui.bar(r("pb"), { thin: true });
    return {
      update(s) {
        const b = (s.hw && s.hw.battery) || null;
        if (!b || b.pct == null) { for (const k of ["pct", "health", "cycles", "wh", "w", "ad", "t"]) r(k).textContent = "—"; pb.set(0); r("note").textContent = api.t({ fr: "Pas de batterie sur ce Mac.", en: "No battery on this Mac." }); return; }
        r("pct").textContent = `${api.fmt.nf(b.pct)} %`; pb.set(b.pct / 100, b.pct <= 10 ? "var(--red)" : b.pct <= 20 ? "var(--amber)" : "var(--teal)");
        const h = b.apple_pct ?? b.health_pct;
        r("health").textContent = h == null ? "—" : `${api.fmt.nf(h, 1)} %`;
        r("cycles").textContent = b.cycles == null ? "—" : `${b.cycles}${b.cycles_design ? " / " + b.cycles_design : ""}`;
        r("wh").textContent = b.wh_full == null ? "—" : `${api.fmt.nf(b.wh_full, 1)} Wh`;
        r("w").textContent = b.watts == null ? "—" : `${api.fmt.nf(Math.abs(b.watts), 1)} W ${b.watts < 0 || !b.plugged ? api.t({ fr: "consommés", en: "drawn" }) : api.t({ fr: "reçus", en: "in" })}`;
        const ad = b.adapter;
        r("ad").textContent = ad && ad.watts ? `${ad.watts} W` : api.t({ fr: "Aucun", en: "None" });
        r("t").textContent = b.plugged ? (b.min_to_full ? api.fmt.min(b.min_to_full) + api.t({ fr: " avant pleine", en: " to full" }) : "—") : (b.min_to_empty ? api.fmt.min(b.min_to_empty) + api.t({ fr: " restantes", en: " left" }) : "—");
        r("note").textContent = "";
      },
    };
  },
});
