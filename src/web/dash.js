/* Auspex — tableau de bord modulaire.
 *
 * Un widget est un module autonome : un fichier web/widgets/<id>.js qui appelle Auspex.widget({...}).
 * Ce fichier fournit le registre, la grille (ajout, retrait, glisser-déposer, tailles, sauvegarde)
 * et une petite boîte à outils de jauges animées. Voir CONTRIBUTING.md pour écrire un widget.
 * Aucune bibliothèque externe.
 */
"use strict";
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const LS_KEY = "auspex-dash";
  const ID_RE = /^[a-z][a-z0-9-]{1,31}$/;
  // Tailles : [colonnes, rangées] sur une grille de 12 colonnes.
  const SIZES = {
    s: { cols: 4, rows: 2, name: { fr: "Petit", en: "Small" }, short: "S" },
    m: { cols: 6, rows: 2, name: { fr: "Moyen", en: "Medium" }, short: "M" },
    l: { cols: 6, rows: 4, name: { fr: "Grand", en: "Large" }, short: "L" },
    xl: { cols: 8, rows: 4, name: { fr: "Très grand", en: "Extra large" }, short: "XL" },
    full: { cols: 12, rows: 3, name: { fr: "Pleine largeur", en: "Full width" }, short: "▭" },
  };
  const SIZE_KEYS = Object.keys(SIZES);
  const DEFAULT_LAYOUT = [
    ["chip", "xl"], ["temp-cpu", "s"], ["temp-gpu", "s"],
    ["memory", "s"], ["storage", "s"], ["internet", "s"],
    ["power", "s"], ["battery", "s"], ["fluidity", "s"],
    ["chart-load", "m"], ["chart-temp", "m"],
  ];

  // ------------------------------------------------------------ langue
  let lang = (navigator.language || "fr").toLowerCase().startsWith("fr") ? "fr" : "en";
  const t = v => v == null ? "" : typeof v === "string" ? v : (v[lang] ?? v.fr ?? v.en ?? "");

  // ------------------------------------------------------------ registre
  const registry = new Map();
  function widget(def) {
    const bad = why => { console.warn(`[Auspex] widget refusé (${def && def.id}) : ${why}`); return false; };
    if (!def || typeof def !== "object") return bad("définition absente");
    if (!ID_RE.test(def.id || "")) return bad("id invalide (a-z, 0-9, tirets, 2 à 32 caractères)");
    if (registry.has(def.id)) return bad("id déjà utilisé");
    if (!t(def.name)) return bad("name manquant");
    if (typeof def.create !== "function") return bad("create(el, api) manquant");
    const sizes = (def.sizes || SIZE_KEYS).filter(s => SIZES[s]);
    if (!sizes.length) return bad("aucune taille valide");
    const size = sizes.includes(def.size) ? def.size : sizes[0];
    registry.set(def.id, Object.freeze({ ...def, sizes, size }));
    return true;
  }

  // ------------------------------------------------------------ animation partagée
  // Une valeur animée : set(v) la fait glisser vers v ; draw(v) est appelé à chaque image.
  const active = new Set();
  let H = null;   // aides fournies par app.js (start)
  const reduced = () => !H || H.reduced() || document.hidden;
  const EASE = {
    out: p => 1 - Math.pow(1 - p, 3),
    back: p => { const c = 1.4; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); },   // léger dépassement, comme une aiguille
  };
  function tween(draw, { ms = 450, ease = "out" } = {}) {
    const a = {
      value: null, from: 0, to: null, t0: 0,
      set(v) {
        if (v == null || !isFinite(v)) { a.to = null; draw(null); return; }
        if (a.value == null || reduced()) { a.value = a.to = v; active.delete(a); draw(v); return; }
        if (v === a.to) return;
        // changement à peine visible : on pose la valeur sans animer (économise la batterie)
        if (Math.abs(v - a.value) <= Math.abs(a.value) * 0.015) { a.value = a.to = v; active.delete(a); draw(v); return; }
        a.from = a.value; a.to = v; a.t0 = performance.now(); active.add(a); H.kick();
      },
      step(now) {
        const p = Math.min(1, (now - a.t0) / ms);
        a.value = a.from + (a.to - a.from) * EASE[ease](p);
        if (p >= 1) { a.value = a.to; active.delete(a); }
        draw(a.value);
      },
      stop() { active.delete(a); },
    };
    return a;
  }
  function frame() { const now = performance.now(); for (const a of [...active]) a.step(now); }

  // ------------------------------------------------------------ boîte à outils de jauges
  const svg = (tag, attrs = {}, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const polar = (cx, cy, r, deg) => [cx + r * Math.cos(deg * Math.PI / 180), cy + r * Math.sin(deg * Math.PI / 180)];
  const arcD = (cx, cy, r, a0, a1) => {
    const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };

  const ui = {
    /** Cadran à arc (260°) : graduations, arc coloré, pastille au bout, valeur au centre. */
    dial(host, { min = 0, max = 100, step = 10, labelEvery = 3, fmt = v => Math.round(v), unit = "", color = () => "var(--cobalt)" } = {}) {
      const A0 = 140, A1 = 400, R = 74, cx = 100, cy = 94;
      const root = svg("svg", { viewBox: "0 0 200 172", class: "g-dial", role: "img" });
      svg("path", { class: "g-trk", d: arcD(cx, cy, R, A0, A1) }, root);
      const arc = svg("path", { class: "g-arc", d: "" }, root);
      let k = 0;
      for (let v = min; v <= max + 1e-9; v += step, k++) {
        const a = A0 + (v - min) / (max - min) * (A1 - A0), [x0, y0] = polar(cx, cy, R - 13, a), [x1, y1] = polar(cx, cy, R - (k % labelEvery ? 17 : 21), a);
        svg("line", { class: "g-tick", x1: x0, y1: y0, x2: x1, y2: y1 }, root);
        if (k % labelEvery === 0) { const [tx, ty] = polar(cx, cy, R - 31, a); svg("text", { class: "g-scale", x: tx, y: ty + 3, "text-anchor": "middle" }, root).textContent = Math.round(v); }
      }
      const dot = svg("circle", { class: "g-dot", r: 6.5 }, root);
      const val = svg("text", { class: "g-val", x: cx, y: cy + 12, "text-anchor": "middle" }, root);
      const u = svg("text", { class: "g-unit", x: cx, y: cy + 30, "text-anchor": "middle" }, root); u.textContent = unit;
      host.appendChild(root);
      let target = null;
      const tw = tween(v => {
        if (v == null) { arc.setAttribute("d", ""); val.textContent = "—"; return; }
        const a = A0 + clamp((v - min) / (max - min), 0, 1) * (A1 - A0), col = color(target);
        arc.setAttribute("d", arcD(cx, cy, R, A0, Math.max(A0 + .1, a))); arc.style.stroke = col;
        const [x, y] = polar(cx, cy, R, a); dot.setAttribute("cx", x); dot.setAttribute("cy", y); dot.style.fill = col;
        val.textContent = fmt(v);
      }, { ms: 700 });
      return { set(v) { target = v; tw.set(v); }, el: root };
    },

    /** Manomètre à aiguille (demi-cercle), zones colorées, échelle linéaire ou logarithmique. */
    needle(host, { min = 0, max = 100, log = false, zones = [], ticks = [], fmtTick = v => v } = {}) {
      const cx = 100, cy = 104, R = 84;
      const f = v => log ? (Math.log10(clamp(v, min, max)) - Math.log10(min)) / (Math.log10(max) - Math.log10(min)) : (clamp(v, min, max) - min) / (max - min);
      const ang = v => 180 + 180 * f(v);
      const root = svg("svg", { viewBox: "0 0 200 116", class: "g-needle", role: "img" });
      let from = min;
      for (const [to, col] of zones) { svg("path", { class: "g-zone", d: arcD(cx, cy, R, ang(from) + .6, ang(to) - .6), style: `stroke:${col}` }, root); from = to; }
      for (const v of ticks) {
        const a = ang(v), [x0, y0] = polar(cx, cy, R - 10, a), [x1, y1] = polar(cx, cy, R - 17, a), [tx, ty] = polar(cx, cy, R - 28, a);
        svg("line", { class: "g-tick", x1: x0, y1: y0, x2: x1, y2: y1 }, root);
        svg("text", { class: "g-scale", x: tx, y: ty + 3, "text-anchor": "middle" }, root).textContent = fmtTick(v);
      }
      const hand = svg("g", { class: "g-hand" }, root);
      svg("path", { d: `M${cx - 4} ${cy} L${cx} ${cy - R + 6} L${cx + 4} ${cy} Z` }, hand);
      svg("circle", { class: "g-hub", cx, cy, r: 8 }, root);
      host.appendChild(root);
      const tw = tween(v => { hand.setAttribute("transform", `rotate(${(v == null ? 180 : ang(v)) - 270} ${cx} ${cy})`); hand.style.opacity = v == null ? .25 : 1; }, { ms: 900, ease: "back" });
      tw.set(null); hand.setAttribute("transform", `rotate(-90 ${cx} ${cy})`);
      return { set: v => tw.set(v), el: root };
    },

    /** Anneau complet (pourcentage), texte au centre. */
    ring(host, { stroke = 14, fmt = v => Math.round(v * 100) + " %", sub = "" } = {}) {
      const S = 160, r = S / 2 - stroke / 2 - 2, c = 2 * Math.PI * r;
      const root = svg("svg", { viewBox: `0 0 ${S} ${S}`, class: "g-ring", role: "img" });
      svg("circle", { class: "g-trk", cx: S / 2, cy: S / 2, r, style: `stroke-width:${stroke}` }, root);
      const arc = svg("circle", { class: "g-arc", cx: S / 2, cy: S / 2, r, style: `stroke-width:${stroke}`, "stroke-dasharray": c, "stroke-dashoffset": c, transform: `rotate(-90 ${S / 2} ${S / 2})` }, root);
      const val = svg("text", { class: "g-val", x: S / 2, y: S / 2 + 6, "text-anchor": "middle" }, root);
      const s2 = svg("text", { class: "g-unit", x: S / 2, y: S / 2 + 26, "text-anchor": "middle" }, root); s2.textContent = sub;
      host.appendChild(root);
      const tw = tween(v => { arc.setAttribute("stroke-dashoffset", c * (1 - clamp(v ?? 0, 0, 1))); val.textContent = v == null ? "—" : fmt(v); }, { ms: 800 });
      return { set(v, color, subText) { if (color) arc.style.stroke = color; if (subText != null) s2.textContent = subText; tw.set(v); }, el: root };
    },

    /** Barre de LED (vumètre) avec mémoire de crête qui redescend doucement. */
    leds(host, { n = 24, color = i => i < n * .6 ? "var(--teal)" : i < n * .85 ? "var(--amber)" : "var(--red)" } = {}) {
      const root = document.createElement("div"); root.className = "g-leds";
      const segs = Array.from({ length: n }, (_, i) => { const s = document.createElement("i"); s.style.setProperty("--on", color(i)); s.style.transitionDelay = `${i * 10}ms`; root.appendChild(s); return s; });
      host.appendChild(root);
      let peak = -1;
      return {
        set(frac) {
          const lit = frac == null ? 0 : Math.round(clamp(frac, 0, 1) * n);
          peak = Math.max(lit - 1, peak - 1);
          segs.forEach((s, i) => { s.classList.toggle("on", i < lit); s.classList.toggle("peak", i === peak && i >= lit); });
        }, el: root,
      };
    },

    /** Barre horizontale simple ; set(frac, couleur). */
    bar(host, { thin = false } = {}) {
      const root = document.createElement("div"); root.className = "g-bar" + (thin ? " thin" : "");
      const i = document.createElement("i"); root.appendChild(i); host.appendChild(root);
      return { set(f, col) { i.style.width = clamp(f ?? 0, 0, 1) * 100 + "%"; if (col) i.style.background = col; }, el: root };
    },

    /** Nombre animé dans un élément. */
    num(el, fmt = v => Math.round(v)) {
      const tw = tween(v => { el.textContent = v == null ? "—" : fmt(v); }, { ms: 450 });
      return { set: v => tw.set(v) };
    },

    /** Courbe défilante des 5 dernières minutes (clé d'historique : voir CONTRIBUTING). */
    chart(canvas, series, opts) { return H.chart(canvas, series, opts); },
  };

  // ------------------------------------------------------------ grille
  let grid, cards = new Map(), layout = [], editing = false, onChange = null;

  function loadLayout() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_KEY) || "null");
      if (raw && raw.v === 1 && Array.isArray(raw.items)) {
        const seen = new Set();
        return raw.items.filter(it => it && registry.has(it.id) && !seen.has(it.id) && seen.add(it.id))
          .map(it => ({ id: it.id, size: registry.get(it.id).sizes.includes(it.size) ? it.size : registry.get(it.id).size }));
      }
    } catch (e) { /* disposition illisible : on repart de celle d'origine */ }
    return defaultLayout();
  }
  const defaultLayout = () => DEFAULT_LAYOUT.filter(([id]) => registry.has(id))
    .map(([id, size]) => ({ id, size: registry.get(id).sizes.includes(size) ? size : registry.get(id).size }));
  function saveLayout() {
    layout = [...grid.children].map(el => ({ id: el.dataset.id, size: el.dataset.size }));
    localStorage.setItem(LS_KEY, JSON.stringify({ v: 1, items: layout }));
    onChange && onChange();
  }

  function apiFor(card, def) {
    return {
      t, lang: () => lang, ui, size: () => card.dataset.size,
      meta(text) { card.querySelector(".w-meta").textContent = text ?? ""; },
      color: name => H.colors()[name], colors: () => H.colors(),
      fmt: H.fmt, esc: H.esc, history: key => H.history(key), th: () => H.last() && H.last().th,
      go: v => { location.hash = v; }, getJSON: H.getJSON, post: H.post, toast: H.toast,
      openBoost: H.openBoost, boostInfo: H.boostInfo,
      el(html) { const d = document.createElement("div"); d.innerHTML = html; return d.firstElementChild; },
      svg,
    };
  }

  function makeCard(item) {
    const def = registry.get(item.id);
    const card = document.createElement("article");
    card.className = "wcard"; card.dataset.id = def.id; card.dataset.size = item.size;
    card.setAttribute("aria-label", t(def.name));
    if (def.go) { card.classList.add("w-link"); card.tabIndex = 0; }
    const sizeBtns = def.sizes.map(s => `<button type="button" data-size="${s}" title="${H.esc(t(SIZES[s].name))}" aria-label="${H.esc(t({ fr: "Taille", en: "Size" }) + " " + t(SIZES[s].name))}">${SIZES[s].short}</button>`).join("");
    card.innerHTML = `<header class="w-head"><h3>${H.esc(t(def.name))}</h3><span class="w-meta"></span></header>
      <div class="w-body"></div>
      <div class="w-tools">
        <button type="button" class="w-grip" aria-label="${H.esc(t({ fr: "Déplacer", en: "Move" }) + " " + t(def.name))}" title="${H.esc(t({ fr: "Glisser pour déplacer (ou flèches du clavier)", en: "Drag to move (or arrow keys)" }))}"><svg viewBox="0 0 12 18"><circle cx="3" cy="3" r="1.6"/><circle cx="9" cy="3" r="1.6"/><circle cx="3" cy="9" r="1.6"/><circle cx="9" cy="9" r="1.6"/><circle cx="3" cy="15" r="1.6"/><circle cx="9" cy="15" r="1.6"/></svg></button>
        <div class="w-sizes">${sizeBtns}</div>
        <button type="button" class="w-del" aria-label="${H.esc(t({ fr: "Retirer", en: "Remove" }) + " " + t(def.name))}" title="${H.esc(t({ fr: "Retirer du tableau de bord", en: "Remove from dashboard" }))}">×</button>
      </div>`;
    markSize(card);
    const body = card.querySelector(".w-body");
    let inst = {};
    try { inst = def.create(body, apiFor(card, def)) || {}; }
    catch (e) {
      console.error(`[Auspex] le widget ${def.id} a échoué`, e);
      body.innerHTML = `<p class="w-fail">${H.esc(t({ fr: "Ce widget n'a pas pu s'afficher.", en: "This widget failed to load." }))}</p>`;
    }
    cards.set(def.id, { card, def, inst });
    return card;
  }
  function markSize(card) { card.querySelectorAll(".w-sizes button").forEach(b => b.classList.toggle("on", b.dataset.size === card.dataset.size)); }

  function call(id, fn, ...args) {
    const c = cards.get(id);
    if (!c || typeof c.inst[fn] !== "function") return;
    try { c.inst[fn](...args); } catch (e) { console.error(`[Auspex] ${id}.${fn}`, e); }
  }

  // FLIP : les cartes glissent vers leur nouvelle place au lieu de sauter.
  function flip(change, skip) {
    const before = new Map([...grid.children].map(el => [el, el.getBoundingClientRect()]));
    change();
    if (reduced()) return;
    for (const [el, r] of before) {
      if (el === skip || !el.isConnected) continue;
      const n = el.getBoundingClientRect(), dx = r.left - n.left, dy = r.top - n.top;
      if (Math.abs(dx) + Math.abs(dy) < 1) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(.2,.8,.2,1)" });
    }
  }

  function setSize(card, size) {
    if (card.dataset.size === size) return;
    flip(() => { card.dataset.size = size; markSize(card); });
    call(card.dataset.id, "resize", size);
    saveLayout(); announce(`${t(registry.get(card.dataset.id).name)} : ${t(SIZES[size].name)}`);
  }
  function remove(card) {
    const id = card.dataset.id;
    call(id, "destroy"); cards.delete(id);
    flip(() => card.remove(), card);
    saveLayout(); announce(t({ fr: "Widget retiré", en: "Widget removed" }));
  }
  function add(id) {
    if (cards.has(id) || !registry.has(id)) return;
    const card = makeCard({ id, size: registry.get(id).size });
    grid.appendChild(card); saveLayout();
    const s = H.last(); if (s) call(id, "update", s);
    card.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "nearest" });
    if (!reduced()) card.animate([{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "ease-out" });
  }

  // ------------------------------------------------------------ glisser-déposer (souris, trackpad, tactile)
  let drag = null;
  function onGripDown(e) {
    const card = e.target.closest(".wcard"); if (!card || !editing || e.button > 0) return;
    e.preventDefault();
    const r = card.getBoundingClientRect();
    drag = { card, grip: e.target.closest(".w-grip"), ox: e.clientX - r.left, oy: e.clientY - r.top, last: null, x: e.clientX, y: e.clientY };
    drag.grip.setPointerCapture(e.pointerId);
    card.classList.add("dragging"); grid.classList.add("is-dragging");
    place();
  }
  function place() {
    const c = drag.card; c.style.transform = "none";
    const n = c.getBoundingClientRect();
    c.style.transform = `translate(${drag.x - drag.ox - n.left}px, ${drag.y - drag.oy - n.top}px) scale(1.02)`;
  }
  function onGripMove(e) {
    if (!drag) return;
    drag.x = e.clientX; drag.y = e.clientY;
    const over = document.elementsFromPoint(e.clientX, e.clientY).map(el => el.closest && el.closest(".wcard")).find(el => el && el !== drag.card && el.parentNode === grid);
    if (over && over !== drag.last) {
      const kids = [...grid.children], from = kids.indexOf(drag.card), to = kids.indexOf(over);
      flip(() => grid.insertBefore(drag.card, from < to ? over.nextSibling : over), drag.card);
    }
    drag.last = over || null;
    place();
  }
  function onGripUp() {
    if (!drag) return;
    const c = drag.card; drag = null;
    const r0 = c.getBoundingClientRect(); c.style.transform = ""; const r1 = c.getBoundingClientRect();
    c.classList.remove("dragging"); grid.classList.remove("is-dragging");
    if (!reduced()) c.animate([{ transform: `translate(${r0.left - r1.left}px, ${r0.top - r1.top}px)` }, { transform: "none" }], { duration: 200, easing: "ease-out" });
    saveLayout();
  }
  function onGripKey(e) {
    const card = e.target.closest(".wcard"), kids = [...grid.children], i = kids.indexOf(card);
    let j = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = i - 1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") j = i + 1;
    if (j == null || j < 0 || j >= kids.length) return;
    e.preventDefault();
    flip(() => grid.insertBefore(card, j > i ? kids[j].nextSibling : kids[j]));
    e.target.focus(); saveLayout();
    announce(`${t(registry.get(card.dataset.id).name)} : ${t({ fr: "position", en: "position" })} ${j + 1}/${kids.length}`);
  }
  let live;
  const announce = msg => { if (live) live.textContent = msg; };

  // ------------------------------------------------------------ montage
  function build() {
    grid.innerHTML = ""; cards.forEach((c, id) => call(id, "destroy")); cards.clear();
    for (const it of layout) grid.appendChild(makeCard(it));
    const s = H.last(); if (s) update(s);
  }
  function setEditing(on) {
    editing = on; grid.parentNode.classList.toggle("editing", on);
    onChange && onChange();
  }
  function update(s) { for (const id of cards.keys()) call(id, "update", s); }

  function gallery() {
    const missing = [...registry.values()].filter(d => !cards.has(d.id)).sort((a, b) => t(a.name).localeCompare(t(b.name), lang));
    const html = missing.length
      ? `<div class="w-gallery">${missing.map(d => `<button type="button" class="w-pick" data-add="${d.id}">
          <b>${H.esc(t(d.name))}</b><span>${H.esc(t(d.description))}</span>
          <small>${d.sizes.map(s => SIZES[s].short).join(" · ")}</small></button>`).join("")}</div>`
      : `<p class="empty">${H.esc(t({ fr: "Tous les widgets sont déjà sur le tableau de bord.", en: "Every widget is already on the dashboard." }))}</p>`;
    H.modal(t({ fr: "Ajouter un widget", en: "Add a widget" }), html, [{ label: t({ fr: "Fermer", en: "Close" }), value: null }]);
    document.querySelectorAll("#modal-body [data-add]").forEach(b => b.addEventListener("click", () => {
      add(b.dataset.add); H.closeModal();
    }));
  }

  /** Appelé par app.js une fois les aides prêtes ; charge les widgets puis dessine la grille. */
  async function start(helpers, host) {
    H = helpers;
    if (helpers.lang) lang = helpers.lang;
    let list = { js: [], css: [] };
    try { list = await (await fetch("/widgets/index.json", { cache: "no-store" })).json(); } catch (e) { console.error("[Auspex] liste des widgets illisible", e); }
    for (const href of list.css || []) {
      const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "/widgets/" + href; document.head.appendChild(l);
    }
    await Promise.all((list.js || []).map(src => new Promise(res => {
      const s = document.createElement("script"); s.src = "/widgets/" + src; s.async = false;
      s.onload = s.onerror = res; document.head.appendChild(s);
    })));

    host.innerHTML = `<div class="dash-bar">
        <button type="button" class="ghost small" id="dash-edit"></button>
        <span class="dash-edit-only"><button type="button" class="ghost small" id="dash-add"></button>
        <button type="button" class="ghost small" id="dash-reset"></button></span>
        <span class="sr-only" aria-live="polite" id="dash-live"></span>
      </div><div class="dash-grid" id="dash-grid"></div>`;
    grid = host.querySelector("#dash-grid"); live = host.querySelector("#dash-live");
    const eb = host.querySelector("#dash-edit"), ab = host.querySelector("#dash-add"), rb = host.querySelector("#dash-reset");
    const labels = () => {
      eb.textContent = editing ? t({ fr: "Terminé", en: "Done" }) : t({ fr: "Personnaliser", en: "Customize" });
      eb.className = editing ? "primary small" : "ghost small";
      ab.textContent = t({ fr: "Ajouter un widget", en: "Add a widget" });
      rb.textContent = t({ fr: "Disposition d'origine", en: "Reset layout" });
    };
    onChange = labels;
    eb.addEventListener("click", () => setEditing(!editing));
    ab.addEventListener("click", gallery);
    rb.addEventListener("click", async () => {
      const ok = await H.modal(t({ fr: "Revenir à la disposition d'origine ?", en: "Reset the layout?" }),
        `<p>${H.esc(t({ fr: "Les widgets reprennent leur place et leur taille d'origine.", en: "Widgets go back to their original place and size." }))}</p>`,
        [{ label: t({ fr: "Annuler", en: "Cancel" }), value: false }, { label: t({ fr: "Rétablir", en: "Reset" }), value: true, cls: "primary" }]);
      if (!ok) return;
      localStorage.removeItem(LS_KEY); layout = defaultLayout(); build(); saveLayout();
    });

    grid.addEventListener("click", e => {
      const card = e.target.closest(".wcard"); if (!card) return;
      const sb = e.target.closest(".w-sizes button");
      if (sb) { setSize(card, sb.dataset.size); return; }
      if (e.target.closest(".w-del")) { remove(card); return; }
      if (editing || e.target.closest("button, a, input, label, select")) return;
      const def = registry.get(card.dataset.id); if (def && def.go) location.hash = def.go;
    });
    grid.addEventListener("keydown", e => {
      if (e.target.closest(".w-grip")) { onGripKey(e); return; }
      if (e.key === "Enter" && e.target.classList.contains("w-link") && !editing) location.hash = registry.get(e.target.dataset.id).go;
    });
    grid.addEventListener("pointerdown", e => { if (e.target.closest(".w-grip")) onGripDown(e); });
    grid.addEventListener("pointermove", onGripMove);
    grid.addEventListener("pointerup", onGripUp);
    grid.addEventListener("pointercancel", onGripUp);

    layout = loadLayout(); labels(); build();
  }

  window.Auspex = Object.freeze({
    widget, start, update, frame, busy: () => active.size > 0, t,
    setLang(l) { lang = l === "en" ? "en" : "fr"; if (grid) build(); onChange && onChange(); },
    sizes: SIZES, resetLayout() { localStorage.removeItem(LS_KEY); },
  });
})();
