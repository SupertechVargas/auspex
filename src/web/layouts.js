/* Auspex 6.0 — affichages « Verre » et « Tableau ».
 * Même page, même DOM : ce fichier ajoute seulement
 *   1) une barre d'onglets en haut (copie de la barre latérale), utilisée par Verre (pilules) et Tableau (segments) ;
 *   2) en Tableau, des tableaux triables façon Moniteur d'activité, construits à partir des listes existantes.
 *      La liste d'origine reste dans la page (cachée) : ses boutons gardent leurs actions, le panneau de détails
 *      ne fait que les déclencher. Rien de nouveau n'est envoyé au serveur. */
"use strict";
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const layout = () => root.dataset.layout || "auspex";

  // ------------------------------------------------------------------ 1. barre d'onglets
  const side = $(".side"), main = $("main");
  const bar = document.createElement("nav");
  bar.className = "tabbar"; bar.setAttribute("aria-label", "Sections");
  const tabs = document.createElement("div"); tabs.className = "tabs";
  for (const a of $$(".nav", side)) {
    const t = document.createElement("a");
    t.href = a.getAttribute("href"); t.className = "nav" + (a.classList.contains("on") ? " on" : "");
    t.dataset.view = a.dataset.view; t.textContent = a.textContent.trim();
    tabs.appendChild(t);
  }
  bar.appendChild(tabs);
  main.prepend(bar);

  // ------------------------------------------------------------------ 2. tableaux triables (affichage Tableau)
  const txt = el => el ? el.textContent.replace(/\s+/g, " ").trim() : "";
  const own = el => { if (!el) return ""; const c = el.cloneNode(true); c.querySelectorAll("small, .tag, i, button").forEach(x => x.remove()); return txt(c); };
  const UNIT = { o: 1, b: 1, ko: 1e3, kb: 1e3, mo: 1e6, mb: 1e6, go: 1e9, gb: 1e9, to: 1e12, tb: 1e12 };
  // « 1,2 Go », « 340 Mo/s », « 12 % », « 3,5 » → nombre comparable
  function num(s) {
    const m = String(s).replace(/ | /g, " ").match(/(-?\d[\d ]*(?:[.,]\d+)?)\s*([a-zA-Z]{1,2})?/);
    if (!m) return -Infinity;
    const v = parseFloat(m[1].replace(/ /g, "").replace(",", "."));
    const u = (m[2] || "").toLowerCase();
    return isNaN(v) ? -Infinity : v * (UNIT[u] || 1);
  }
  const N = t => ({ t, v: num(t), num: true });
  const S = t => ({ t, v: String(t).toLowerCase() });

  const TABLES = [
    { src: "#apps", row: ".app", key: r => own($(".nm", r)), sort: [1, "descending"],
      cols: ["Appli", "Mémoire", "CPU", "Part de la RAM", "Processus", "État"],
      cells: r => {
        const sm = txt($(".nm small", r)), pr = sm.match(/([\d,.]+)\s*%/), np = sm.match(/·\s*(\d+)\s/);
        return [S(own($(".nm", r))), N(txt($(".num b", r))), N(txt($(".num.cpu", r))),
          N(pr ? pr[1] + " %" : "—"), N(np ? np[1] : "—"), S(txt($(".tag", r)))];
      } },
    { src: "#procs", row: ".proc", key: r => txt($("span", r)), sort: [1, "descending"],
      cols: ["Processus", "Mémoire"], cells: r => [S(txt($("span", r))), N(txt($("b", r)))] },
    { src: "#dg-energy", row: ".ebar", key: r => txt($("span", r)), sort: [1, "descending"],
      cols: ["Processus", "Impact énergétique moyen"], cells: r => [S(txt($("span", r))), N(txt($("b", r)))] },
    { src: "#netapps", row: ".na-row", key: r => own($("span", r)), sort: [1, "descending"],
      cols: ["Appli", "Reçu", "Envoyé", "Reçu depuis son lancement", "Envoyé depuis son lancement"],
      cells: r => { const b = $$("b", r), tot = txt($("small", r)).split("/");
        return [S(own($("span", r))), N(txt(b[0])), N(txt(b[1])), N((tot[0] || "").trim()), N((tot[1] || "").trim())]; } },
    { src: "#conn", row: ".conn-r", key: r => own($("summary", r.closest(".conn-app"))) + "|" + txt(r.children[0]), sort: [0, "ascending"],
      cols: ["Appli", "Serveur", "Ce que c'est", "Connexions"],
      cells: r => [S(own($("summary", r.closest(".conn-app")))), S(txt(r.children[0])), S(txt(r.children[1])), N(txt(r.children[2]).replace("×", "") || "1")] },
    { src: "#fmap", row: ".fmap-row", key: r => own($("span", r)), sort: [2, "descending"],
      cols: ["Dossier", "Emplacement", "Taille"],
      cells: r => [S(own($("span", r))), S(txt($("span small", r))), N(txt($(":scope > b", r)))],
      open: r => r.matches("[data-fpath]") ? r : null },
    { src: "#startup", row: ".st-item", key: r => txt($("b", r)), sort: [0, "ascending"],
      cols: ["Programme", "État", "Mémoire", "Quand et pour qui"],
      cells: r => [S(txt($("b", r))), S(txt($(".tag", r))), N(txt($(".st-mem", r)) || "—"), S(txt($("small", r)))] },
  ];

  // sélecteur stable d'un bouton (par ses attributs data-*), pour le retrouver après un nouveau rendu de la liste
  const btnSel = b => { const a = [...b.attributes].filter(x => x.name.startsWith("data-")); return a.length ? a.map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join("") : null; };

  const live = [];
  function setup(cfg) {
    const src = $(cfg.src); if (!src) return;
    src.classList.add("tbl-src");
    const host = document.createElement("div"); host.className = "tbl-host";
    host.innerHTML = `<div class="tbl-wrap"><table class="tbl"><thead><tr></tr></thead><tbody></tbody></table></div><div class="tbl-detail" aria-live="polite"></div>`;
    src.after(host);
    const head = $("thead tr", host), body = $("tbody", host), detail = $(".tbl-detail", host), wrap = $(".tbl-wrap", host);
    const st = { col: cfg.sort[0], dir: cfg.sort[1], sel: null, rows: [] };
    cfg.cols.forEach((c, i) => {
      const th = document.createElement("th"); th.textContent = c; th.scope = "col"; th.tabIndex = 0;
      th.addEventListener("click", () => {
        const numeric = !!(st.rows[0] && st.rows[0].c[i].num);
        st.dir = st.col === i ? (st.dir === "descending" ? "ascending" : "descending") : (numeric ? "descending" : "ascending");
        st.col = i; draw();
      });
      th.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); th.click(); } });
      head.appendChild(th);
    });
    function draw() {
      if (layout() !== "tableau") return;
      host.hidden = !!src.closest("[hidden]");
      st.rows = $$(cfg.row, src).map(r => ({ r, k: cfg.key(r), c: cfg.cells(r) }));
      $$("th", head).forEach((th, i) => {
        th.classList.toggle("num", !!(st.rows[0] && st.rows[0].c[i].num));
        if (i === st.col) th.setAttribute("aria-sort", st.dir); else th.removeAttribute("aria-sort");
      });
      const k = st.col, d = st.dir === "ascending" ? 1 : -1;
      const rows = st.rows.slice().sort((a, b) => {
        const x = a.c[k].v, y = b.c[k].v;
        return (x < y ? -1 : x > y ? 1 : 0) * d || a.k.localeCompare(b.k);
      });
      const frag = document.createDocumentFragment();
      if (!rows.length) {
        const tr = document.createElement("tr"), td = document.createElement("td");
        td.colSpan = cfg.cols.length; td.textContent = txt($(".empty", src)) || "—"; tr.appendChild(td); frag.appendChild(tr);
      }
      for (const row of rows) {
        const tr = document.createElement("tr"); tr.dataset.k = row.k;
        if (row.k === st.sel) { tr.className = "sel"; tr.setAttribute("aria-selected", "true"); }
        row.c.forEach(c => { const td = document.createElement("td"); td.textContent = c.t || "—"; if (c.num) td.className = "num"; td.title = c.t || ""; tr.appendChild(td); });
        frag.appendChild(tr);
      }
      body.replaceChildren(frag);
      paintDetail();
    }
    function paintDetail() {
      const row = st.rows.find(r => r.k === st.sel);
      const out = [];
      if (!row) {
        const s = document.createElement("span"); s.className = "grow"; s.textContent = "Choisis une ligne pour voir ses actions."; out.push(s);
      } else {
        const b = document.createElement("b"); b.textContent = row.c[0].t; out.push(b);
        const g = document.createElement("span"); g.className = "grow";
        g.textContent = row.c.slice(1).map((c, i) => c.t ? `${cfg.cols[i + 1]} : ${c.t}` : "").filter(Boolean).join(" · ");
        out.push(g);
        for (const ob of $$("button", row.r)) {
          const sel = btnSel(ob); if (!sel) continue;
          const nb = document.createElement("button");
          nb.className = ob.classList.contains("danger") ? "danger small" : ob.classList.contains("primary") ? "primary small" : "ghost small";
          nb.textContent = txt(ob); nb.disabled = ob.disabled;
          nb.addEventListener("click", () => { const cur = src.querySelector("button" + sel); if (cur && !cur.disabled) cur.click(); });
          out.push(nb);
        }
        if (cfg.open && cfg.open(row.r)) {
          const nb = document.createElement("button"); nb.className = "ghost small"; nb.textContent = "Ouvrir le dossier";
          nb.addEventListener("click", () => { const r = st.rows.find(x => x.k === st.sel); if (r) r.r.click(); });
          out.push(nb);
        }
      }
      // on ne remplace le panneau que s'il a changé : un bouton survolé ne clignote pas à chaque mesure
      const sig = out.map(n => n.outerHTML).join("");
      if (detail.dataset.sig !== sig) { detail.dataset.sig = sig; detail.replaceChildren(...out); }
    }
    body.addEventListener("click", e => {
      const tr = e.target.closest("tr[data-k]"); if (!tr) return;
      st.sel = tr.dataset.k;
      $$("tr", body).forEach(x => { x.classList.toggle("sel", x === tr); x.toggleAttribute("aria-selected", x === tr); });
      paintDetail();
    });
    body.addEventListener("dblclick", e => {
      const tr = e.target.closest("tr[data-k]"); if (!tr) return;
      const row = st.rows.find(x => x.k === tr.dataset.k);
      if (row && cfg.open && cfg.open(row.r)) row.r.click();
    });
    wrap.tabIndex = 0;
    wrap.addEventListener("keydown", e => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const trs = $$("tr[data-k]", body); if (!trs.length) return;
      let i = trs.findIndex(x => x.dataset.k === st.sel);
      i = Math.max(0, Math.min(trs.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)));
      trs[i].click(); trs[i].scrollIntoView({ block: "nearest" });
    });
    let queued = false;
    const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); };
    new MutationObserver(later).observe(src, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "disabled"] });
    live.push(draw);
  }
  TABLES.forEach(setup);

  // le choix d'affichage change (Réglages) : on redessine les tableaux
  new MutationObserver(() => { if (layout() === "tableau") live.forEach(f => f()); })
    .observe(root, { attributes: true, attributeFilter: ["data-layout"] });
  if (layout() === "tableau") live.forEach(f => f());
})();
