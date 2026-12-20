/* Widget « Santé du SSD » : usure, réserve, données écrites, heures de marche, erreurs (lues dans le contrôleur). */
"use strict";
Auspex.widget({
  id: "ssd-health", name: { fr: "Santé du SSD", en: "SSD health" }, go: "storage",
  description: { fr: "Usure, réserve, téraoctets écrits, heures de marche et erreurs du SSD.", en: "SSD wear, spare, terabytes written, power-on hours and errors." },
  sizes: ["l", "xl"], size: "l",
  create(el, api) {
    el.innerHTML = `<div class="wd-list"><div class="wx-line"><span>${api.t({ fr: "Usure", en: "Wear" })}</span><b data-r="wear">—</b></div><div data-r="wb"></div>
      <div class="wx-line"><span>${api.t({ fr: "Réserve", en: "Spare" })}</span><b data-r="spare">—</b></div>
      <div class="wx-line"><span>${api.t({ fr: "Écrit au total", en: "Written" })}</span><b data-r="wr">—</b></div>
      <div class="wx-line"><span>${api.t({ fr: "Heures de marche", en: "Power-on hours" })}</span><b data-r="h">—</b></div>
      <div class="wx-line"><span>${api.t({ fr: "Erreurs média", en: "Media errors" })}</span><b data-r="err">—</b></div>
      <div class="wx-line"><span>${api.t({ fr: "Arrêts brutaux", en: "Unsafe shutdowns" })}</span><b data-r="un">—</b></div>
      <div class="wx-sub" data-r="note"></div></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    const wb = api.ui.bar(r("wb"), { thin: true });
    const set = (k, v, suf = "") => { r(k).textContent = v == null ? "—" : api.fmt.nf(v, Number.isInteger(v) ? 0 : 1) + suf; };
    return {
      update(s) {
        const m = s.disk && s.disk.smart;
        if (!m) { r("note").textContent = api.t({ fr: "Santé du SSD indisponible sur ce Mac.", en: "SSD health unavailable on this Mac." }); return; }
        r("note").textContent = m.passed === false ? api.t({ fr: "Test SMART échoué", en: "SMART test failed" }) : "";
        set("wear", m.wear_pct, " %"); wb.set((m.wear_pct || 0) / 100, m.wear_pct >= 80 ? "var(--red)" : m.wear_pct >= 50 ? "var(--amber)" : "var(--teal)");
        set("spare", m.spare_pct, " %"); set("wr", m.written_tb, " To"); set("h", m.power_on_hours, " h");
        set("err", m.media_errors); set("un", m.unsafe_shutdowns);
        api.meta(m.model || "");
      },
    };
  },
});
