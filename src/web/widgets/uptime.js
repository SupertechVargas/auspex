/* Widget « Allumé depuis » : durée depuis le démarrage, date du démarrage, et rappel de redémarrer si c'est très long. */
"use strict";
Auspex.widget({
  id: "uptime", name: { fr: "Allumé depuis", en: "Uptime" }, go: "checkup",
  description: { fr: "Temps écoulé depuis le dernier démarrage, avec la date et l'heure.", en: "Time since the last startup, with its date and time." },
  sizes: ["s", "m"], size: "s",
  create(el, api) {
    el.innerHTML = `<div class="wd-up"><div class="wx-big" data-r="v">—</div><div class="wx-sub" data-r="since"></div><div class="wx-sub" data-r="tip"></div></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    return {
      update(s) {
        const u = s.uptime; if (u == null) return;
        const d = Math.floor(u / 86400), h = Math.floor(u % 86400 / 3600), m = Math.floor(u % 3600 / 60);
        r("v").textContent = d ? `${d} ${api.t({ fr: "j", en: "d" })} ${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
        const boot = s.inv && s.inv.boot ? new Date(s.inv.boot * 1000) : new Date(Date.now() - u * 1000);
        r("since").textContent = `${api.t({ fr: "Depuis le", en: "Since" })} ${boot.toLocaleString(api.lang() === "en" ? "en-GB" : "fr-FR", { dateStyle: "medium", timeStyle: "short" })}`;
        r("tip").textContent = d >= 14 ? api.t({ fr: "Plus de 14 jours : un redémarrage ferait du bien.", en: "Over 14 days: a restart would help." }) : "";
      },
    };
  },
});
