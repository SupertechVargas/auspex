/* Widget « Ce Mac » : puce, mémoire, temps depuis le démarrage, alertes et note du dernier bilan. */
"use strict";
Auspex.widget({
  id: "system", name: { fr: "Ce Mac", en: "This Mac" }, go: "checkup",
  description: { fr: "Puce, mémoire, allumé depuis, alertes en cours et note du dernier bilan de santé.", en: "Chip, memory, uptime, current alerts and last health check score." },
  sizes: ["s", "m", "l"], size: "m",
  create(el, api) {
    el.innerHTML = `<div class="wx-split"><div class="wx-gauge"></div><div class="wx-side">
      <div class="wx-big" data-r="chip">—</div><div class="wx-sub" data-r="up"></div><div class="wt-alerts" data-r="al"></div></div></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    const ring = api.ui.ring(el.querySelector(".wx-gauge"), { fmt: v => Math.round(v * 100), sub: api.t({ fr: "bilan", en: "check" }) });
    const loadScore = () => api.getJSON("/api/checkup").then(st => {
      const res = st && st.result;
      if (res && res.score != null) ring.set(res.score / 100, res.score >= 85 ? "var(--teal)" : res.score >= 70 ? "var(--cobalt)" : res.score >= 50 ? "var(--amber)" : "var(--red)", res.grade);
      else ring.set(null, null, api.t({ fr: "pas de bilan", en: "no check yet" }));
    }).catch(() => {});
    loadScore(); const timer = setInterval(loadScore, 10 * 60 * 1000);
    let sig = "";
    return {
      update(s) {
        r("chip").textContent = `${s.soc.chip || "Mac"} · ${s.soc.mem_gb || "?"} ${api.fmt.GB}`;
        const h = Math.floor(s.uptime / 3600), d = Math.floor(h / 24);
        r("up").textContent = `${api.t({ fr: "Allumé depuis", en: "Up for" })} ${d ? d + " j " : ""}${h % 24} h ${String(Math.floor(s.uptime % 3600 / 60)).padStart(2, "0")}`;
        const ns = JSON.stringify(s.alerts.map(a => a.msg));
        if (ns !== sig) {
          sig = ns;
          r("al").innerHTML = s.alerts.length ? s.alerts.map(a => `<span class="alert ${api.esc(a.level)}">${api.esc(a.msg)}</span>`).join("")
            : `<span class="alert ok">${api.t({ fr: "Tout est normal", en: "All good" })}</span>`;
        }
      },
      destroy() { clearInterval(timer); },
    };
  },
});
