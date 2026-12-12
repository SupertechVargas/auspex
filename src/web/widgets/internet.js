/* Widget « Internet » : manomètre à aiguille (échelle logarithmique 1 à 1000 ms). */
"use strict";
Auspex.widget({
  id: "internet", name: { fr: "Internet", en: "Internet" }, go: "network",
  description: { fr: "Temps de réponse d'Internet sur un manomètre à aiguille, pertes et gigue.", en: "Internet response time on a needle gauge, loss and jitter." },
  size: "s",
  create(el, api) {
    el.innerHTML = `<div class="wx-split"><div class="wx-gauge wt-needle"><div class="wt-nv"><b data-r="ms">—</b> ms</div></div>
      <dl class="wx-side wx-stats"><dt>${api.t({ fr: "Pertes", en: "Loss" })}</dt><dd data-r="loss">—</dd>
      <dt>${api.t({ fr: "Gigue", en: "Jitter" })}</dt><dd data-r="jit">—</dd><dt>${api.t({ fr: "Box", en: "Router" })}</dt><dd data-r="gw">—</dd></dl></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    const g = api.ui.needle(el.querySelector(".wx-gauge"), { min: 1, max: 1000, log: true,
      zones: [[50, "var(--teal)"], [150, "var(--amber)"], [1000, "var(--red)"]], ticks: [1, 10, 100, 1000] });
    el.querySelector(".wx-gauge").prepend(g.el);
    const ms = api.ui.num(r("ms"), v => api.fmt.nf(v));
    return {
      update(s) {
        const i = s.net.inet || {}, gw = s.net.gw || {};
        g.set(i.ms); ms.set(i.ms);
        r("loss").textContent = i.loss_pct == null ? "—" : api.fmt.nf(i.loss_pct) + " %";
        r("jit").textContent = i.jitter_ms == null ? "—" : api.fmt.nf(i.jitter_ms, 1) + " ms";
        r("gw").textContent = gw.ms == null ? api.t({ fr: "muette", en: "silent" }) : api.fmt.nf(gw.ms, 1) + " ms";
        api.meta(i.ms == null ? api.t({ fr: "pas de réponse", en: "no answer" }) : "");
      },
    };
  },
});
