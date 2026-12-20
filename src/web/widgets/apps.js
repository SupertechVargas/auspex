/* Widget « Applications gourmandes » : les applis qui occupent le plus de mémoire, avec une barre chacune. */
"use strict";
Auspex.widget({
  id: "apps", name: { fr: "Applications gourmandes", en: "Top apps" }, go: "memory",
  description: { fr: "Les applications qui occupent le plus de mémoire en ce moment.", en: "The apps using the most memory right now." },
  sizes: ["m", "l"], size: "m",
  create(el, api) {
    el.innerHTML = `<div class="wd-list" data-r="list"></div>`;
    const list = el.querySelector('[data-r="list"]');
    let sig = "";
    return {
      update(s) {
        const n = api.size() === "l" ? 8 : 4;
        const apps = ((s.inv && s.inv.top_apps) || []).slice(0, n);
        const max = Math.max(1, ...apps.map(a => a.rss || 0));
        const ns = JSON.stringify([n, apps.map(a => [a.name, Math.round((a.rss || 0) / 1e7)])]);
        if (ns === sig) return;
        sig = ns;
        list.innerHTML = apps.length ? apps.map(a => `<div class="wd-row"><span class="wd-name" title="${api.esc(a.name)}">${api.esc(a.name)}</span>
          <span class="wd-bar"><i style="width:${Math.max(3, 100 * (a.rss || 0) / max)}%"></i></span><b>${api.esc(api.fmt.bytes(a.rss))}</b></div>`).join("")
          : `<div class="wx-sub">${api.t({ fr: "Mesure en cours…", en: "Measuring…" })}</div>`;
        api.meta(apps.length ? `${apps.length} ${api.t({ fr: "applis", en: "apps" })}` : "");
      },
    };
  },
});
