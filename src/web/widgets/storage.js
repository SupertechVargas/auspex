/* Widget « SSD » : jauge façon réservoir (graduée tous les 10 %), place libre et débits. */
"use strict";
Auspex.widget({
  id: "storage", name: { fr: "SSD", en: "SSD" }, go: "storage",
  description: { fr: "Place occupée sur une jauge graduée, place libre et lecture/écriture en direct.", en: "Used space on a graduated gauge, free space and live read/write." },
  size: "s",
  create(el, api) {
    el.innerHTML = `<div class="wt-ssd"><div class="wx-big"><span data-r="free">—</span> <small>${api.t({ fr: "Go libres", en: "GB free" })}</small></div>
      <div class="wt-tank"><i data-r="fill"></i>${Array.from({ length: 9 }, (_, i) => `<u style="left:${(i + 1) * 10}%"></u>`).join("")}</div>
      <div class="wx-sub" data-r="used"></div>
      <div class="wt-io"><span>↓ ${api.t({ fr: "lecture", en: "read" })} <b data-r="rd">—</b></span><span>↑ ${api.t({ fr: "écriture", en: "write" })} <b data-r="wr">—</b></span></div></div>`;
    const r = k => el.querySelector(`[data-r="${k}"]`);
    const free = api.ui.num(r("free"), v => api.fmt.nf(v, 1));
    return {
      update(s) {
        const d = s.disk; if (!d.total) return;
        const used = d.used / d.total, th = (s.th && s.th.disk_used_pct) || [85, 92];
        free.set(d.free / 1e9);
        const f = r("fill"); f.style.width = used * 100 + "%";
        f.style.background = used * 100 >= th[1] ? "var(--red)" : used * 100 >= th[0] ? "var(--amber)" : "var(--cobalt)";
        r("used").textContent = `${api.fmt.nf(used * 100)} % ${api.t({ fr: "occupés sur", en: "used of" })} ${api.fmt.nf(d.total / 1e9)} ${api.fmt.GB}`;
        r("rd").textContent = api.fmt.rate(d.read_bps); r("wr").textContent = api.fmt.rate(d.write_bps);
      },
    };
  },
});
