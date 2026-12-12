/* Widget « Batterie » : pile dessinée qui se remplit, éclair animé en charge, autonomie et limite de charge. */
"use strict";
Auspex.widget({
  id: "battery", name: { fr: "Batterie", en: "Battery" },
  description: { fr: "Niveau, autonomie, santé et limite de charge, avec le bouton Batterie et fluidité.", en: "Level, time left, health and charge limit, with the Battery and smoothness button." },
  size: "s",
  create(el, api) {
    el.innerHTML = `<div class="wt-batt"><svg class="wt-cell" viewBox="0 0 120 56" aria-hidden="true">
        <rect class="sh" x="2" y="4" width="106" height="48" rx="11"/><rect class="tip" x="111" y="19" width="6" height="18" rx="3"/>
        <rect class="lvl" x="7" y="9" width="0" height="38" rx="7"/>
        <path class="bolt" d="M60 12 L48 31 H58 L54 45 L68 25 H58 Z"/></svg>
      <div><div class="wx-big"><span data-r="pct">—</span><small> %</small></div><div class="wx-sub" data-r="sub"></div></div>
      <div class="wx-sub wt-more" data-r="more"></div>
      <button type="button" class="ghost small wt-act">${api.t({ fr: "Batterie et fluidité…", en: "Battery and smoothness…" })}</button></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`), lvl = el.querySelector(".lvl"), svgEl = el.querySelector("svg");
    el.querySelector(".wt-act").addEventListener("click", () => api.openBoost());
    const pct = api.ui.num(r("pct"), v => api.fmt.nf(v));
    return {
      update(s) {
        const b = (s.hw && s.hw.battery) || {}, info = api.boostInfo() || {};
        if (b.pct == null) { r("pct").textContent = "—"; r("sub").textContent = api.t({ fr: "Pas de batterie", en: "No battery" }); return; }
        pct.set(b.pct);
        lvl.setAttribute("width", Math.max(4, 96 * b.pct / 100));
        lvl.style.fill = b.pct <= 10 ? "var(--red)" : b.pct <= 20 ? "var(--amber)" : "var(--teal)";
        svgEl.classList.toggle("charging", !!b.charging);
        const bits = [];
        if (b.plugged) bits.push(b.charging ? api.t({ fr: "En charge", en: "Charging" }) + (b.min_to_full ? ` · ${api.t({ fr: "pleine dans", en: "full in" })} ${api.fmt.min(b.min_to_full)}` : "") : api.t({ fr: "Branché, charge en pause", en: "Plugged in, not charging" }));
        else bits.push(b.min_to_empty ? `≈ ${api.fmt.min(b.min_to_empty)} ${api.t({ fr: "restantes", en: "left" })}` : api.t({ fr: "Sur batterie", en: "On battery" }));
        r("sub").textContent = bits.join("");
        const more = [];
        if (b.health_pct != null) more.push(`${api.t({ fr: "Santé", en: "Health" })} ${api.fmt.nf(b.health_pct, 1)} %`);
        if (b.cycles != null) more.push(`${b.cycles} ${api.t({ fr: "cycles", en: "cycles" })}`);
        if (info.charge_limit && info.charge_limit < 100) more.push(`${api.t({ fr: "limite", en: "limit" })} ${info.charge_limit} %`);
        if (info.lowpower && info.lowpower[b.plugged ? "ac" : "battery"]) more.push(api.t({ fr: "Économie d'énergie", en: "Low Power Mode" }));
        r("more").textContent = more.join(" · ");
      },
    };
  },
});
