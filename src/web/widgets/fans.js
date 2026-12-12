/* Widget « Ventilateur » : hélice qui tourne à une vitesse proportionnelle aux tours/minute. */
"use strict";
Auspex.widget({
  id: "fans", name: { fr: "Ventilateur", en: "Fan" }, go: "energy",
  description: { fr: "Hélice qui tourne au rythme réel du ventilateur.", en: "A fan that spins at the real fan speed." },
  sizes: ["s", "m"], size: "s",
  create(el, api) {
    const blades = Array.from({ length: 7 }, (_, i) => `<path transform="rotate(${i * 360 / 7} 50 50)" d="M50 50 C44 34 46 16 58 9 C64 20 62 38 50 50 Z"/>`).join("");
    el.innerHTML = `<div class="wx-split"><div class="wx-gauge wt-fan"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="ring" cx="50" cy="50" r="46"/>
        <g class="rot">${blades}</g><circle class="hub" cx="50" cy="50" r="9"/></svg></div>
      <div class="wx-side"><div class="wx-big" data-r="rpm">—</div><div class="wx-sub" data-r="sub"></div></div></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`), rot = el.querySelector(".rot");
    return {
      update(s) {
        const f = (s.fans || [])[0];
        if (!f) { r("rpm").textContent = "—"; r("sub").textContent = api.t({ fr: "Pas de ventilateur (refroidissement passif)", en: "No fan (passive cooling)" }); rot.style.animationDuration = "0s"; return; }
        r("rpm").textContent = api.fmt.nf(f.rpm) + api.t({ fr: " tr/min", en: " rpm" });
        r("sub").textContent = f.rpm > 0 ? `${api.fmt.nf(100 * f.rpm / (f.max_rpm || 7200))} % ${api.t({ fr: "du maximum", en: "of max" })}` : api.t({ fr: "À l'arrêt : le Mac est assez frais", en: "Stopped: the Mac is cool enough" });
        // vitesse visuelle : un tour en 1,2 s à 1 200 tr/min, 0,2 s au maximum
        rot.classList.toggle("spin", f.rpm > 0);
        if (f.rpm > 0) rot.style.animationDuration = Math.max(.18, 1440 / f.rpm) + "s";
        if ((s.fans || []).length > 1) api.meta(`${s.fans.length} ${api.t({ fr: "ventilateurs", en: "fans" })}`);
      },
    };
  },
});
