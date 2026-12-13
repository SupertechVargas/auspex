/* Widget « Fluidité » : verdict en un mot et curseur sur une piste vert-orange-rouge. */
"use strict";
Auspex.widget({
  id: "fluidity", name: { fr: "Fluidité", en: "Smoothness" }, go: "memory",
  description: { fr: "Le Mac est-il fluide ? Verdict selon la pression mémoire, et bouton pour libérer de la mémoire.", en: "Is the Mac smooth? A verdict from memory pressure, and a button to free memory." },
  size: "s",
  create(el, api) {
    el.innerHTML = `<div class="wt-flu"><div class="wx-big" data-r="word">—</div>
      <div class="wt-track"><i data-r="mark"></i></div><div class="wx-sub" data-r="sub"></div>
      <button type="button" class="ghost small wt-act">${api.t({ fr: "Libérer de la mémoire…", en: "Free up memory…" })}</button></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    el.querySelector(".wt-act").addEventListener("click", () => api.openBoost());
    return {
      update(s) {
        const p = s.mem.pressure_pct;
        const [w, c] = p == null ? ["—", "ink-3"] : p < 50 ? [api.t({ fr: "Fluide", en: "Smooth" }), "teal"] : p < 75 ? [api.t({ fr: "Chargée", en: "Busy" }), "amber"] : [api.t({ fr: "Saturée", en: "Saturated" }), "red"];
        r("word").textContent = w; r("word").style.color = c === "ink-3" ? "var(--ink-3)" : `var(--${c}-ink)`;
        r("mark").style.left = (p ?? 0) + "%";
        r("sub").textContent = p == null ? "" : `${api.t({ fr: "pression", en: "pressure" })} ${api.fmt.nf(p)} % · swap ${api.fmt.nf((s.mem.swap_used || 0) / 1024 ** 3, 1)} ${api.fmt.GB}`;
      },
    };
  },
});
