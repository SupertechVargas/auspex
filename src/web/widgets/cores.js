/* Widget « Cœurs en détail » : charge et fréquence de chaque cœur, efficacité (E) et performance (P). */
"use strict";
Auspex.widget({
  id: "cores", name: { fr: "Cœurs en détail", en: "Cores in detail" }, go: "energy",
  description: { fr: "Charge et fréquence de chaque cœur du processeur.", en: "Load and frequency of every CPU core." },
  sizes: ["l", "xl"], size: "l",
  create(el, api) {
    el.innerHTML = `<div class="wd-list wd-cores" data-r="list"></div>`;
    const list = el.querySelector('[data-r="list"]');
    let rows = [];
    return {
      update(s) {
        const cores = [];
        for (const t of s.cpu.tiers || []) t.cores.forEach((c, i) => cores.push({ label: `${t.label}${i + 1}`, tier: t.label, u: c.u, f: c.f }));
        if (rows.length !== cores.length) {
          list.innerHTML = cores.map(c => `<div class="wd-row"><span class="wd-name t-${api.esc(c.tier)}">${api.esc(c.label)}</span>
            <span class="wd-bar"><i></i></span><b></b><small></small></div>`).join("");
          rows = [...list.querySelectorAll(".wd-row")];
        }
        cores.forEach((c, i) => {
          const r = rows[i];
          r.querySelector("i").style.width = Math.max(2, (c.u || 0) * 100) + "%";
          r.querySelector("b").textContent = c.u == null ? "—" : api.fmt.nf(c.u * 100) + " %";
          r.querySelector("small").textContent = c.f == null ? "" : api.fmt.nf(c.f) + " MHz";
        });
        api.meta(cores.length ? `${cores.length} ${api.t({ fr: "cœurs", en: "cores" })}` : "");
      },
    };
  },
});
