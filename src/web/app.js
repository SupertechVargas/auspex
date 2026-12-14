/* Auspex — interface. Aucune bibliothèque externe. */
"use strict";

// Jeton d'accès : jamais servi par le réseau. L'app le donne directement à la page ; en mode
// navigateur, il arrive dans l'adresse (#t=…), est rangé pour cet onglet puis effacé de l'adresse.
const TOKEN = (() => {
  if (typeof window.__AUSPEX_TOKEN__ === "string") return window.__AUSPEX_TOKEN__;
  const m = location.hash.match(/^#t=([A-Za-z0-9_-]{32,128})$/);
  if (m) { sessionStorage.setItem("auspex-t", m[1]); history.replaceState(null, "", location.pathname); }
  return sessionStorage.getItem("auspex-t") || "";
})();
// Toutes les lectures /api portent le jeton.
const _fetch = window.fetch.bind(window);
window.fetch = (url, opt = {}) => {
  if (typeof url === "string" && url.startsWith("/api/")) opt = { ...opt, headers: { ...(opt.headers || {}), "X-Auspex-Token": TOKEN } };
  return _fetch(url, opt);
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const NS = "http://www.w3.org/2000/svg";
// Dans l'app native (fenêtre WebKit), on laisse la place aux boutons rouge/orange/vert.
const IN_APP = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.auspex);
document.documentElement.classList.add(IN_APP ? "in-app" : "in-browser");

// Apparence : gardée dans ce navigateur (ou dans l'app), appliquée avant le premier dessin.
// Couleurs d'accent de macOS (clair, sombre). Seule table de couleurs écrite en clair hors tokens.css :
// les pastilles de Réglages doivent montrer la couleur avant qu'elle soit appliquée.
const ACCENTS = { bleu: ["#007AFF", "#0A84FF"], violet: ["#AF52DE", "#BF5AF2"], rose: ["#FF2D55", "#FF375F"], rouge: ["#FF3B30", "#FF453A"],
                  orange: ["#FF9500", "#FF9F0A"], jaune: ["#FFCC00", "#FFD60A"], vert: ["#34C759", "#30D158"], graphite: ["#8E8E93", "#98989D"] };
const LOOK_DEFAULT = { theme: "auto", accent: "system", accentHex: ACCENTS.bleu[0], density: "comfort", zoom: "1", anim: true, contrast: false, layout: "auspex", lang: "auto" };
const ACCENT_NAMES = { system: "Comme le Mac", bleu: "Bleu", violet: "Violet", rose: "Rose", rouge: "Rouge", orange: "Orange", jaune: "Jaune", vert: "Vert", graphite: "Graphite" };
// Anciennes couleurs d'Auspex 5 (réglage gardé ou thème importé) : la plus proche dans la liste de macOS.
const ACCENT_OLD = { cobalt: "bleu", lagon: "vert", cuivre: "orange" };
// Toute apparence lue (stockage, fichier de thème importé) passe par ce filtre : seules les valeurs connues restent.
const LOOK_CHOICES = { theme: ["auto", "light", "dark"], accent: ["system", ...Object.keys(ACCENTS), "custom"], density: ["comfort", "compact"],
                       zoom: ["0.9", "1", "1.1", "1.2"], layout: ["auspex", "verre", "tableau"], lang: ["auto", "fr", "en"] };
function cleanLook(o) {
  const out = { ...LOOK_DEFAULT };
  if (!o || typeof o !== "object") return out;
  if (typeof o.accent === "string" && ACCENT_OLD[o.accent]) o = { ...o, accent: ACCENT_OLD[o.accent] };
  for (const [k, list] of Object.entries(LOOK_CHOICES)) if (list.includes(String(o[k]))) out[k] = String(o[k]);
  for (const k of ["anim", "contrast"]) if (typeof o[k] === "boolean") out[k] = o[k];
  if (typeof o.accentHex === "string" && /^#[0-9a-fA-F]{6}$/.test(o.accentHex)) out.accentHex = o.accentHex.toUpperCase();
  return out;
}
let LOOK = { ...LOOK_DEFAULT };
try { LOOK = cleanLook(JSON.parse(localStorage.getItem("auspex-look") || localStorage.getItem("sysmon-look") || "{}")); } catch (e) { /* réglages illisibles : défaut */ }
// Couleur personnalisée : version plus claire pour le mode sombre
function mixHex(a, b, f) {
  const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  return "#" + p(a).map((v, i) => Math.round(v + (p(b)[i] - v) * f).toString(16).padStart(2, "0")).join("");
}
// Ce que l'app native dit du Mac : couleur d'accent choisie dans Réglages Système, « réduire la transparence ».
let SYS = (window.__AUSPEX_SYS__ && typeof window.__AUSPEX_SYS__ === "object") ? window.__AUSPEX_SYS__ : {};
const HEX = /^#[0-9A-F]{6}$/i;
let REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches || !LOOK.anim;
function applyLook() {
  const r = document.documentElement;
  if (LOOK.theme === "auto") r.removeAttribute("data-theme"); else r.dataset.theme = LOOK.theme;
  const dark = LOOK.theme === "dark" || (LOOK.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  r.dataset.scheme = dark ? "dark" : "light";
  r.dataset.layout = LOOK.layout;
  let ac = null;
  if (LOOK.accent === "custom") ac = [LOOK.accentHex, mixHex(LOOK.accentHex, "#FFFFFF", .35)];
  else if (LOOK.accent === "system") ac = HEX.test(SYS.accent || "") ? [SYS.accent, HEX.test(SYS.accentDark || "") ? SYS.accentDark : SYS.accent] : null;
  else ac = ACCENTS[LOOK.accent] || null;
  if (!ac || (LOOK.accent === "bleu")) { r.style.removeProperty("--accent"); r.style.removeProperty("--accent-ink"); }
  else { const c = ac[dark ? 1 : 0]; r.style.setProperty("--accent", c);
    // texte en couleur d'accent : assombri en clair (jaune, vert…) pour rester lisible
    r.style.setProperty("--accent-ink", dark ? c : mixHex(c, "#000000", LOOK.accent === "jaune" ? .5 : .22)); }
  r.classList.toggle("compact", LOOK.density === "compact");
  r.classList.toggle("noanim", !LOOK.anim);
  r.classList.toggle("contrast", !!LOOK.contrast);
  r.classList.toggle("opaque", !!SYS.reduceTransparency);
  if (!IN_APP) r.style.zoom = LOOK.zoom === "1" ? "" : LOOK.zoom;
  REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches || !LOOK.anim;
}
applyLook();
// Appelé par l'app quand l'accent ou la transparence de macOS changent.
window.auspexSys = o => { if (o && typeof o === "object") { SYS = o; applyLook(); if (typeof readColors === "function") { readColors(); dirty = true; } } };
// Langue : réglage « auto » = langue de macOS. L'anglais est appliqué par i18n.js sur ce qui s'affiche.
const LANG = LOOK.lang !== "auto" ? LOOK.lang : (navigator.language || "fr").toLowerCase().startsWith("fr") ? "fr" : "en";
window.AuspexI18n && AuspexI18n.setLang(LANG);
// Réglages tenus par l'app (Touch ID, notifications, ouverture de session, thème de la fenêtre, zoom)
function appPrefs(...msg) {
  const h = IN_APP && window.webkit.messageHandlers.auspexPrefs;
  return h ? h.postMessage(msg) : Promise.resolve(null);
}
const HIST = 300;               // 5 min à 1 mesure/s
const GiB = 1024 ** 3;

// ---------------------------------------------------------------- formats
const nf = (v, d = 0) => v == null || isNaN(v) ? "—" :
  Number(v).toLocaleString(LANG === "en" ? "en-US" : "fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
// Unités d'octets : Go/Mo/Ko en français, GB/MB/KB en anglais
const U = LANG === "en" ? { G: "GB", M: "MB", K: "KB", o: "B" } : { G: "Go", M: "Mo", K: "Ko", o: "o" };
function fmtBytes(b, dec = 1) {
  if (b == null) return "—";
  if (b >= 1e9) return nf(b / 1e9, dec) + " " + U.G;
  if (b >= 1e6) return nf(b / 1e6, b >= 1e8 ? 0 : 1) + " " + U.M;
  if (b >= 1e3) return nf(b / 1e3, 0) + " " + U.K;
  return nf(b, 0) + " " + U.o;
}
const fmtRate = b => b == null ? "—" : fmtBytes(b) + "/s";
function fmtUptime(s) {
  if (!s) return "";
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return "Allumé depuis " + (d ? `${d} j ` : "") + `${h} h ${String(m).padStart(2, "0")}`;
}
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
let C = {};
function readColors() {
  C = { cobalt: css("--accent"), gpu: css("--purple"), teal: css("--green"), amber: css("--orange"), red: css("--red"),
        cyan: css("--teal-sys"), ink: css("--ink"), ink3: css("--ink-3"), line: css("--line"), ink2: css("--ink-2"), panel: css("--panel") };
}
readColors();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { applyLook(); readColors(); dirty = true; });
const tempColor = t => t == null ? C.ink3 : t < 70 ? C.teal : t < 90 ? C.amber : C.red;

// ---------------------------------------------------------------- réseau HTTP
// Actions qui modifient le Mac : dans l'app, Touch ID d'abord (si le verrou est activé).
const SENSITIVE = {
  "/api/trash": "mettre des fichiers à la Corbeille", "/api/empty-trash": "vider la Corbeille",
  "/api/quit-app": "fermer une appli", "/api/uninstall": "désinstaller une appli",
  "/api/tool": "lancer un outil de maintenance", "/api/purge": "vider le cache disque",
  "/api/dupes/trash": "mettre des fichiers à la Corbeille",
  "/api/boost": "fermer des applis et libérer de la mémoire", "/api/lowpower": "changer le mode Économie d'énergie",
  "/api/settings": "modifier les réglages d'Auspex",
  "/api/startup/toggle": "changer ce qui démarre tout seul", "/api/tabs/close": "fermer un onglet",
  "/api/history/export": "exporter ton historique", "/api/shutdown": "arrêter Auspex",
  "/api/leftovers/trash": "mettre des restes d'applis à la Corbeille", "/api/clean/run": "nettoyer le disque",
  "/api/restart": "redémarrer le Mac", "/api/icloud/evict": "libérer de la place iCloud sur le Mac",
};
async function post(path, body = {}) {
  const auth = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.auspexAuth;
  if (auth && SENSITIVE[path]) {
    let ok = false;
    try { ok = await auth.postMessage(SENSITIVE[path]); } catch (e) { ok = false; }
    if (!ok) { toast("Action annulée : identité non confirmée.", "err"); throw new Error("auth"); }
  }
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-Auspex-Token": TOKEN },
                                body: JSON.stringify(body) });
  if (r.status === 403) { toast("Accès refusé : ouvre Auspex depuis son icône (ou relance start.command).", "err"); throw new Error("403"); }
  return r.json();
}
function toast(msg, kind = "ok", ms = 5000) {
  const t = document.createElement("div");
  t.cn = "toast " + kind; t.innerHTML = msg;
  $("#toasts").appendChild(t);
  setTimeout(() => t.remove(), ms);
}
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

// ---------------------------------------------------------------- nombres animés
const tweens = new Map();
// Ne touche au texte ou à la classe que s'ils changent : sinon le navigateur recalcule la page pour rien.
Object.defineProperty(Element.prototype, "txt", { set(v) { v = v == null ? "" : String(v); if (this.textContent !== v) this.textContent = v; } });
Object.defineProperty(Element.prototype, "cn", { set(v) { if (this.getAttribute("class") !== v) this.setAttribute("class", v); } });
Element.prototype.setCls = function (v) { if (this.getAttribute("class") !== v) this.setAttribute("class", v); };
// Ne reconstruit un bloc que si son contenu change : la fenêtre ouverte consomme moins.
Object.defineProperty(Element.prototype, "htmlIf", { set(v) { if (this._h !== v) { this._h = v; this.innerHTML = v; } } });
function setK(key, value, dec = 0, fmt) {
  for (const el of $$(`[data-k="${key}"]`)) {
    if (value == null || isNaN(value)) { el.txt = "—"; tweens.delete(el); continue; }
    const cur = tweens.get(el);
    const from = cur ? cur.val() : parseFloat(el.dataset.v);
    el.dataset.v = value;
    // Pas d'animation si l'élément est caché, la fenêtre aussi, ou si la valeur ne bouge pas :
    // c'est ce qui coûtait le plus de CPU (des dizaines de chiffres animés en permanence).
    if (REDUCED || document.hidden || !el.offsetParent || !isFinite(from) || Math.abs(from - value) < 1e-9) {
      tweens.delete(el); el.txt = fmt ? fmt(value) : nf(value, dec); continue;
    }
    tweens.set(el, { from, to: value, t0: performance.now(), dec, fmt,
      val() { const p = Math.min(1, (performance.now() - this.t0) / 350); return this.from + (this.to - this.from) * (1 - Math.pow(1 - p, 3)); } });
    kick();
  }
}
function setText(key, text) { for (const el of $$(`[data-k="${key}"]`)) { tweens.delete(el); el.txt = text; } }

// ---------------------------------------------------------------- historiques
const H = {};
function push(key, v) { (H[key] ||= []).push(v ?? null); if (H[key].length > HIST) H[key].shift(); }

// ---------------------------------------------------------------- graphiques canvas (défilement continu)
class Chart {
  constructor(canvas, series, opts = {}) {
    this.c = canvas; this.series = series; this.o = opts; this.ctx = canvas.getContext("2d");
    // hauteur fixée si l'attribut existe (sinon elle grandirait à chaque dessin) ; un widget, lui, la règle en CSS
    if (canvas.hasAttribute("height")) canvas.style.height = canvas.getAttribute("height") + "px";
  }
  draw(frac) {
    const c = this.c, dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    if (!w) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const x = this.ctx; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
    const n = this.o.points || HIST, padB = this.o.axis === false ? 2 : 14, padT = 4;
    let lo = this.o.min ?? Infinity, hi = this.o.max ?? -Infinity;
    for (const s of this.series) for (const v of (H[s.key] || []).slice(-n)) if (v != null) {
      if (this.o.min == null) lo = Math.min(lo, v); if (this.o.max == null || this.o.grow) hi = Math.max(hi, v);
    }
    if (!isFinite(lo)) lo = 0; if (!isFinite(hi)) hi = 1; if (hi - lo < (this.o.span || 1e-9)) hi = lo + (this.o.span || 1);
    const Y = v => padT + (h - padT - padB) * (1 - (v - lo) / (hi - lo));
    const step = w / (n - 1);
    if (this.o.axis !== false) {
      x.strokeStyle = C.line; x.lineWidth = 1; x.fillStyle = C.ink3; x.font = "10px -apple-system";
      for (const g of [lo, (lo + hi) / 2, hi]) { const y = Math.round(Y(g)) + .5; x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke();
        x.fillText((this.o.fmt || (v => nf(v)))(g), 2, Math.max(10, y - 3)); }
    }
    for (const s of this.series) {
      const d = (H[s.key] || []).slice(-n); if (d.length < 2) continue;
      const off = (n - d.length) * step - frac * step, col = C[s.color] || s.color;
      x.beginPath(); let started = false, first = 0, last = 0;
      d.forEach((v, i) => { if (v == null) { started = false; return; } const px = off + i * step, py = Y(v);
        if (!started) { x.moveTo(px, py); started = true; if (!first) first = px; } else x.lineTo(px, py); last = px; });
      x.strokeStyle = col; x.lineWidth = s.width || 1.8; x.lineJoin = "round"; x.stroke();
      if (s.fill) { x.lineTo(last, h - padB); x.lineTo(first || off, h - padB); x.closePath();
        const gr = x.createLinearGradient(0, padT, 0, h); gr.addColorStop(0, col + "44"); gr.addColorStop(1, col + "00"); x.fillStyle = gr; x.fill(); }
    }
  }
}
const charts = [];
function chart(id, series, opts) { const c = new Chart(typeof id === "string" ? $(id) : id, series, opts); charts.push(c); dirty = true;
  c.destroy = () => { const i = charts.indexOf(c); if (i >= 0) charts.splice(i, 1); }; return c; }
const pct = v => nf(v) + " %";
chart("#ch-mem", [{ key: "press", color: "cobalt", fill: 1 }, { key: "swapp", color: "amber" }], { min: 0, max: 100, fmt: pct });
chart("#ch-lat", [{ key: "gw", color: "teal" }, { key: "inet", color: "cobalt", fill: 1 }], { min: 0, span: 20, fmt: v => nf(v) + " ms" });
chart("#ch-net", [{ key: "nin", color: "cobalt", fill: 1 }, { key: "nout", color: "amber" }], { min: 0, span: 1e4, fmt: fmtRate });
chart("#ch-pow", [{ key: "psys", color: "teal", fill: 1 }, { key: "pchip", color: "cobalt" }], { min: 0, span: 2, fmt: v => nf(v, 1) + " W" });
chart("#ch-flow", [{ key: "pin", color: "amber", fill: 1 }, { key: "psys", color: "teal" }], { min: 0, span: 5, fmt: v => nf(v, 0) + " W" });

// Cadrans, puce et tuiles de l'accueil : voir dash.js et web/widgets/.
function svgEl(tag, attrs, parent) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent && parent.appendChild(e); return e; }

// ---------------------------------------------------------------- anneaux (pression, disque)
function ring(svg, size, stroke) {
  const r = size / 2 - stroke, c = 2 * Math.PI * r;
  svg.innerHTML = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--sunk)" stroke-width="${stroke}"/>
    <circle class="rv" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c}" transform="rotate(-90 ${size / 2} ${size / 2})" style="transition: stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1), stroke .4s"/>
    <text x="50%" y="48%" text-anchor="middle" style="font: 600 ${size / 5.2}px var(--font-d); fill: var(--ink); font-variant-numeric: tabular-nums; letter-spacing: -.02em" class="rt">—</text>
    <text x="50%" y="62%" text-anchor="middle" style="font: 500 12px var(--font); fill: var(--ink-2)" class="rs"></text>`;
  const arc = $(".rv", svg);
  const anim = arc.getAttribute("style");
  return (f, color, text, sub) => { arc.style.transition = document.hidden ? "none" : anim.replace("transition: ", "");
    arc.style.strokeDashoffset = c * (1 - Math.max(0, Math.min(1, f))); arc.style.stroke = color;
    $(".rt", svg).txt = text; $(".rs", svg).txt = sub; };
}
const pressureRing = ring($("#pressure-ring"), 200, 16);
const diskRing = ring($("#disk-ring"), 220, 18);

// ---------------------------------------------------------------- chaîne réseau animée
const net = { gwOk: null, inetOk: null, inBps: 0, outBps: 0, pk: [] };
(function buildNet() {
  const svg = $("#netchain");
  const nodes = [[90, "Ce Mac", "M"], [380, "Box", "B"], [670, "Internet", "I"]];
  net.l1 = svgEl("line", { class: "link", x1: 130, y1: 62, x2: 340, y2: 62 }, svg);
  net.l2 = svgEl("line", { class: "link", x1: 420, y1: 62, x2: 630, y2: 62 }, svg);
  net.ms1 = svgEl("text", { class: "ms", x: 235, y: 44 }, svg); net.wifiT = svgEl("text", { class: "s", x: 235, y: 86 }, svg); net.btT = svgEl("text", { class: "s", x: 52, y: 164, style: "text-anchor:start" }, svg); net.ms2 = svgEl("text", { class: "ms", x: 525, y: 44 }, svg);
  net.n = nodes.map(([x, label, k]) => {
    const c = svgEl("circle", { class: "node", cx: x, cy: 62, r: 38 }, svg);
    const ico = { M: "M-14 -9h28v18h-28zM-19 13h38", B: "M-15 2h30v10h-30zM-9 -12v14M9 -12v14M-4 7h.01", I: "M0 -15a15 15 0 1 0 .01 0M-15 0h30M0 -15c-6 8-6 22 0 30M0 -15c6 8 6 22 0 30" }[k];
    svgEl("path", { class: "ico", d: ico, transform: `translate(${x} 62)` }, svg);
    svgEl("text", { x, y: 120 }, svg).txt = label;
    const sub = svgEl("text", { class: "s", x, y: 138 }, svg);
    return { c, sub };
  });
  net.layer = svgEl("g", {}, svg);
})();
function netFrame(dt) {
  // paquets : bleus vers le Mac (reçu), orange vers Internet (envoyé) ; fréquence ~ log du débit
  const rate = b => b > 0 ? Math.min(6, Math.log10(b + 1) - 1.5) : 0;
  if (net.gwOk && net.inetOk && !REDUCED) {
    if (Math.random() < rate(net.inBps) * dt) net.pk.push({ x: 630, dir: -1, el: svgEl("circle", { class: "pkt", r: 4, cy: 62 }, net.layer) });
    if (Math.random() < rate(net.outBps) * dt) net.pk.push({ x: 130, dir: 1, el: svgEl("circle", { class: "pkt up", r: 3.5, cy: 62 }, net.layer) });
  }
  net.pk = net.pk.filter(p => {
    p.x += p.dir * 260 * dt;
    if (p.x > 340 && p.x < 420) p.x += p.dir * 80;   // traverse la box d'un saut
    if (p.x < 130 || p.x > 630) { p.el.remove(); return false; }
    p.el.setAttribute("cx", p.x); return true;
  });
}

// ---------------------------------------------------------------- alimentation et ports
const flow = { pin: 0, sys: 0, bat: 0, plugged: false, dots: [] };
const healthRing = ring($("#health-ring"), 200, 16);
(function buildFlow() {
  const svg = $("#powerflow");
  const N = { A: [90, 115], M: [330, 115], S: [570, 52], B: [570, 178] };
  const ICO = {
    A: "M-6 -14v8M6 -14v8M-12 -6h24v6a12 12 0 0 1-24 0zM0 12v6",
    M: "M-15 -10h30v19h-30zM-20 13h40",
    S: "M-11 -11h22v22h-22zM-6 -6h12v12h-12zM-11 -4h-4M-11 4h-4M11 -4h4M11 4h4M-4 -11v-4M4 -11v-4M-4 11v4M4 11v4",
    B: "M-14 -8h26v16h-26zM12 -3h3v6h-3M-10 -4v8",
  };
  flow.links = {
    AM: svgEl("path", { class: "link", d: `M${N.A[0] + 40} ${N.A[1]} H${N.M[0] - 40}` }, svg),
    MS: svgEl("path", { class: "link", d: `M${N.M[0] + 40} ${N.M[1]} C${N.M[0] + 130} ${N.M[1]} ${N.S[0] - 130} ${N.S[1]} ${N.S[0] - 40} ${N.S[1]}` }, svg),
    MB: svgEl("path", { class: "link", d: `M${N.M[0] + 40} ${N.M[1]} C${N.M[0] + 130} ${N.M[1]} ${N.B[0] - 130} ${N.B[1]} ${N.B[0] - 40} ${N.B[1]}` }, svg),
  };
  flow.layer = svgEl("g", {}, svg);
  const lab = { A: "Chargeur", M: "Entrée du Mac", S: "Machine", B: "Batterie" };
  flow.n = {};
  for (const k in N) {
    const [x, y] = N[k];
    const c = svgEl("circle", { class: "node", cx: x, cy: y, r: 36 }, svg);
    svgEl("path", { class: "ico", d: ICO[k], transform: `translate(${x} ${y})` }, svg);
    const side = k === "S" || k === "B";
    const t = svgEl("text", side ? { x: x + 52, y: y - 16, style: "text-anchor:start" } : { x, y: y + 54 }, svg); t.txt = lab[k];
    const w = svgEl("text", { class: "w", x: side ? x + 52 : x, y: side ? y + 4 : y + 78, style: side ? "text-anchor:start" : "" }, svg);
    const sub = svgEl("text", { class: "s", x: side ? x + 52 : x, y: side ? y + 22 : y + 96, style: side ? "text-anchor:start" : "" }, svg);
    flow.n[k] = { c, w, sub };
  }
  // appareils branchés (téléphone, clé, disque…) : affiché seulement quand il y en a
  flow.links.MD = svgEl("path", { class: "link", d: `M${N.M[0] + 40} ${N.M[1]} C${N.M[0] + 130} ${N.M[1]} ${570 - 130} 280 ${570 - 40} 280`, style: "display:none" }, svg);
  const g = svgEl("g", { style: "display:none" }, svg);
  const c = svgEl("circle", { class: "node on", cx: 570, cy: 280, r: 36 }, g);
  svgEl("path", { class: "ico", d: "M-7 -14h14v28h-14zM-2 10h4", transform: "translate(570 280)" }, g);
  svgEl("text", { x: 622, y: 264, style: "text-anchor:start" }, g).txt = "Appareils branchés";
  flow.D = { g, c, w: svgEl("text", { class: "w", x: 622, y: 284, style: "text-anchor:start" }, g), sub: svgEl("text", { class: "s", x: 622, y: 302, style: "text-anchor:start" }, g) };
})();
function flowFrame(dt) {
  if (REDUCED) return;
  // un point = un « paquet » d'énergie ; fréquence proportionnelle aux watts
  const spawn = (key, w, rev) => {
    if (w > 0.3 && Math.random() < Math.min(6, 1 + w / 5) * dt) {
      const path = flow.links[key];
      flow.dots.push({ path, len: path.getTotalLength(), t: 0, rev, el: svgEl("circle", { class: "dot", r: 3.2 }, flow.layer) });
    }
  };
  if (flow.plugged) { spawn("AM", flow.pin); spawn("MS", flow.sys); spawn("MB", flow.bat); }
  else { spawn("MB", flow.sys, true); spawn("MS", flow.sys); }
  if (flow.devs) spawn("MD", flow.devs);
  flow.dots = flow.dots.filter(d => {
    d.t += dt * 0.9;
    if (d.t >= 1) { d.el.remove(); return false; }
    const pt = d.path.getPointAtLength(d.len * (d.rev ? 1 - d.t : d.t));
    d.el.setAttribute("cx", pt.x); d.el.setAttribute("cy", pt.y); return true;
  });
}
const fmtW = w => w == null ? "—" : nf(w, w < 10 ? 1 : 0) + " W";
const fmtMin = m => m == null ? "—" : m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`;
const PORT_ICO = `<svg viewBox="0 0 38 38"><rect x="6" y="13" width="26" height="12" rx="6"/><path d="M12 19h14"/></svg>`;
let usbKnown = null, portKnown = null;
function portDetail(pd, plugged) {
  const c = pd.contract ? pd.pdos[pd.contract - 1] : null;
  const best = pd.pdos.reduce((m, x) => x.w > (m ? m.w : 0) ? x : m, null);
  const issues = (pd.shorts || 0) + (pd.hard_resets || 0) + (pd.errors || 0);
  return `<div class="pdc">
    ${c && pd.connected ? `<small>${T("Alimentation négociée", "Negotiated power")} : <b>${nf(c.v, 0)} V · ${nf(c.a, 2)} A = ${nf(c.w, 0)} W</b></small>`
      : best ? `<small>${T("Dernier chargeur sur ce port", "Last charger on this port")} : <b>${nf(best.w, 0)} W max</b></small>` : `<small>${T("Aucun chargeur utilisé sur ce port", "No charger used on this port yet")}</small>`}
    <small>${T("Branchements comptés par le port", "Connections counted by the port")} : ${pd.attach ?? "?"}</small>
    <small class="${issues ? "warn" : ""}">${issues ? T(`${pd.shorts || 0} court-circuit, ${pd.hard_resets || 0} réinitialisation, ${pd.errors || 0} erreur : essaie un autre câble`, `${pd.shorts || 0} short circuit, ${pd.hard_resets || 0} reset, ${pd.errors || 0} error: try another cable`)
      : T("Aucun court-circuit ni erreur : port en bon état", "No short circuit or error: port in good shape")}</small>
  </div>`;
}
function renderPower(s) {
  const p = s.power, hw = s.hw || {}, b = hw.battery || {};
  const plugged = !!(b.plugged ?? p.plugged);
  const pin = plugged ? (p.dc_in || 0) : 0, sys = p.sys || 0;
  const bat = plugged ? Math.max(0, pin - sys) : sys;
  Object.assign(flow, { pin, sys, bat, plugged });
  const n = flow.n, ad = b.adapter;
  n.A.c.classList.toggle("on", plugged); n.M.c.classList.toggle("on", plugged);
  n.A.w.txt = plugged ? (ad && ad.watts ? `${ad.watts} W max` : "branché") : "débranché";
  // côté prise : le chargeur perd ~10-15 % en chaleur ; estimation, pas une mesure
  n.A.sub.txt = plugged && ad ? `${nf(ad.volts, 0)} V · ≈ ${nf(pin / 0.87, 0)} W à la prise` : "";
  n.M.w.txt = plugged ? fmtW(pin) : "0 W";
  n.M.sub.txt = plugged && ad && ad.watts ? `${Math.round(100 * pin / ad.watts)} % du chargeur` : "";
  n.S.w.txt = fmtW(sys); n.S.sub.txt = `dont puce ${fmtW(p.chip)}`;
  n.B.w.txt = (plugged ? (bat > 0.3 ? "+" : "") : "−") + fmtW(bat);
  n.B.sub.txt = b.pct != null ? `${b.pct} % · ${plugged ? (b.charging ? "en charge" : "charge en pause") : "fournit l'énergie"}` : "";
  for (const k of ["AM", "MS", "MB"]) flow.links[k].classList.toggle("on", plugged || k !== "AM");
  $("#flow-state").txt = plugged ? (b.charging ? `Recharge complète dans ${fmtMin(b.min_to_full)}` : "Branché, charge en pause") : `Autonomie estimée ${fmtMin(b.min_to_empty)}`;
  // batterie
  if (b.health_pct != null) {
    const hp = b.apple_pct != null ? b.apple_pct : b.health_pct;
    healthRing(hp / 100, hp >= 80 ? C.teal : hp >= 70 ? C.amber : C.red, nf(hp, 0) + " %", T("capacité max.", "max capacity"));
    $("#bh-apple").txt = b.apple_pct != null ? T(`${b.apple_pct} % (le même chiffre que Réglages > Batterie)`, `${b.apple_pct} % (same figure as Settings > Battery)`) : "—";
    $("#bh-cap").txt = T(`${b.full_mah} mAh sur ${b.design_mah} d'origine (${nf(b.health_pct, 1)} %)`, `${b.full_mah} mAh of ${b.design_mah} original (${nf(b.health_pct, 1)} %)`);
    $("#bh-cyc").txt = `${b.cycles} sur ${b.cycles_design || 1000} prévus`;
    $("#bh-v").txt = b.volts ? nf(b.volts, 2) + " V" : "—";
    $("#bh-a").txt = b.amps != null ? `${nf(b.amps, 2)} A (${b.watts > 0 ? "+" : ""}${nf(b.watts, 1)} W)` : "—";
    $("#bh-t").txt = plugged ? (b.min_to_full ? `pleine dans ${fmtMin(b.min_to_full)}` : b.full ? "pleine" : "—") : fmtMin(b.min_to_empty);
    $("#bh-wh").txt = b.wh_full ? `${nf(b.wh_full, 1)} Wh (${b.full_mah} mAh)` : "—";
    $("#bh-rem").txt = b.remaining_mah ? `${b.remaining_mah} mAh${b.pct != null ? ` (${b.pct} %)` : ""}` : "—";
    const cond = s.inv && s.inv.power && s.inv.power.condition;
    const bx = b.extra || {};
    $("#bh-temp").txt = bx.temp_c != null ? T(`${nf(bx.temp_c, 1)} °C${bx.life_avg_c != null ? ` (moyenne de sa vie : ${nf(bx.life_avg_c, 1)} °C)` : ""}`,
      `${nf(bx.temp_c, 1)} °C${bx.life_avg_c != null ? ` (lifetime average: ${nf(bx.life_avg_c, 1)} °C)` : ""}`) : "—";
    $("#bh-life").txt = bx.life_max_c != null ? `${nf(bx.life_max_c, 1)} °C` : "—";
    $("#bh-cells").txt = bx.cell_spread_mv != null ? T(`${bx.cell_spread_mv <= 30 ? "bon" : bx.cell_spread_mv <= 80 ? "correct" : "déséquilibré"} (${bx.cells_mv.length} cellules, écart ${bx.cell_spread_mv} mV)`,
      `${bx.cell_spread_mv <= 30 ? "good" : bx.cell_spread_mv <= 80 ? "fair" : "unbalanced"} (${bx.cells_mv.length} cells, ${bx.cell_spread_mv} mV apart)`) : "—";
    $("#bh-cond").txt = cond ? ({ Good: "Normal", Fair: "Correct", Poor: "Faible", "Service Recommended": "Réparation recommandée" }[cond] || cond) : "—";
    $("#bh-note").txt = (hp >= 80 ? T("En bon état : Apple considère une batterie usée sous 80 %. ", "Good condition: Apple considers a battery worn below 80 %. ") : T("Usure avancée : Apple recommande un remplacement sous 80 %. ", "Advanced wear: Apple recommends a replacement below 80 %. "))
      + (b.apple_pct != null && Math.abs(b.apple_pct - b.health_pct) >= 1 ? T(`Pourquoi deux chiffres ? La mesure brute est ce que la batterie peut stocker aujourd'hui : elle bouge de quelques % selon la température, la charge et le calibrage, même sur une batterie neuve. Apple affiche une valeur lissée, qui sert pour la garantie : c'est elle qui compte.`,
          `Why two figures? The raw reading is what the battery can hold today: it moves a few % with temperature, charge level and calibration, even on a new battery. Apple shows a smoothed value, used for warranty: that's the one that counts.`) : "");
  }
  // chargeur
  $("#adapter").htmlIf = !plugged ? `<p class="empty">Sur batterie : aucun chargeur branché.</p>` : !ad ? `<p class="empty">Chargeur détecté, détails indisponibles.</p>` :
    `<div class="kv"><span>Puissance maximale</span><b>${ad.watts} W</b></div>
     <div class="kv"><span>Tension et courant négociés</span><b>${nf(ad.volts, 0)} V · ${nf(ad.amps, 2)} A</b></div>
     <div class="kv"><span>Le Mac en tire (mesuré, côté câble)</span><b>${fmtW(pin)}</b></div>
     <div class="kv"><span>À la prise (estimé)</span><b>≈ ${fmtW(pin / 0.87)}</b></div>
     <div class="kv"><span>Type</span><b>${esc(ad.name || "—")}${ad.wireless ? " (sans fil)" : ""}</b></div>
     ${ad.profiles.length ? `<p class="hint">Profils USB-PD proposés par le chargeur (le Mac choisit celui en couleur) :</p>
     <div class="pd">${ad.profiles.map((q, i) => `<span class="${i === ad.profile_used ? "on" : ""}">${nf(q.v, 0)} V · ${nf(q.a, 2)} A = ${nf(q.v * q.a, 0)} W</span>`).join("")}</div>` : ""}`;
  // ports
  const ports = hw.ports || [];
  const pds = (s.inv && s.inv.pd) || [];
  $("#ports").htmlIf = ports.length ? ports.map((q, i) => {
    const pd0 = pds.find(x => String(x.n) === String(q.id)) || pds[i];
    // contrat de charge actif seulement si le Mac est vraiment sur secteur
    const pd = pd0 && { ...pd0, connected: plugged && !!pd0.contract };
    const dev = pluggedDevices(s).find(d => d.out && String(d.port) === String(q.id));
    const po = dev && dev.out;
    const busy = q.busy || (pd && pd.connected) || !!po;
    const live = po ? `<div class="port-live"><svg viewBox="0 0 200 14" preserveAspectRatio="none"><path d="M0 7H200"/><path class="run" d="M0 7H200" style="animation-duration:${Math.max(0.35, 2.4 - po.w / 5).toFixed(2)}s"/></svg>
        <small>${T(`Donne <b>${nf(po.w, 1)} W</b> à l'appareil · ${nf(po.v, 2)} V · ${nf(po.a, 2)} A${po.contract_w ? ` · ${nf(po.contract_w, 0)} W accordés au plus` : ""}`,
          `Giving <b>${nf(po.w, 1)} W</b> to the device · ${nf(po.v, 2)} V · ${nf(po.a, 2)} A${po.contract_w ? ` · up to ${nf(po.contract_w, 0)} W granted` : ""}`)}</small></div>` : "";
    const pn = portNames()[q.id];
    const ask = busy && !pn ? `<div class="port-ask"><small>${T("Ce port est celui :", "This port is the one:")}</small>
        <button class="ghost small" data-pname="${esc(q.id)}" data-v="back">${T("du fond (vers l'écran)", "at the back (near the screen)")}</button>
        <button class="ghost small" data-pname="${esc(q.id)}" data-v="front">${T("de devant", "at the front")}</button></div>` : "";
    return `<div class="port ${busy ? "busy" : ""} ${po ? "live" : ""}">${PORT_ICO}
      <b>${esc(portLabel(q.id))} · ${esc(q.kind)}</b><small>${esc(q.speed || "")}</small>
      <small>${busy ? (q.devices.length ? q.devices.map(d => esc(d.name)).join(", ") : pd && pd.connected ? T("chargeur branché", "charger connected") : po ? T("appareil en charge", "device charging") : "appareil branché") : "libre"}</small>
      ${live}${pd && !po ? portDetail(pd) : ""}${ask}</div>`;
  }).join("")
    : `<p class="empty">Aucun port Thunderbolt détecté.</p>`;
  const usb = hw.usb || [];
  const row = (d, child) => `<div class="usb-dev ${child ? "child" : ""}"><span>${esc(d.name || "Appareil")}${d.vendor ? ` <small>· ${esc(d.vendor)}</small>` : ""}</span>
      <small>${[d.speed, d.ma_required != null ? `demande ${d.ma_required} mA` : null, d.ma_available != null ? `dispo ${d.ma_available} mA` : null, d.disk ? "disque " + esc(d.disk) : null].filter(Boolean).map(esc).join(" · ")}</small></div>`
      + (d.children || []).map(c => row(c, true)).join("");
  $("#usb").htmlIf = usb.length ? usb.map(d => row(d)).join("") : `<p class="empty">Aucun appareil USB branché. Branches-en un : il apparaît ici en quelques secondes.</p>`;
  // branchement / débranchement : petit message
  const names = new Set(); const walk = l => l.forEach(d => { names.add(d.name); walk(d.children || []); }); walk(usb);
  if (usbKnown) {
    for (const nm of names) if (!usbKnown.has(nm)) toast(`Branché : <b>${esc(nm)}</b>`);
    for (const nm of usbKnown) if (!names.has(nm)) toast(`Débranché : ${esc(nm)}`);
  }
  if (hw.ts) usbKnown = names;
  const act = new Map((hw.usbc || []).map(u => [u.port, u.active]));
  if (portKnown && hw.usbc) for (const [n, on] of act) {
    if (portKnown.get(n) === on) continue;
    const d = pluggedDevices(s).find(x => String(x.port) === String(n));
    toast(on ? T(`Branché sur le <b>${esc(portLabel(n))}</b> : ${esc(d ? d.name : "appareil")}`, `Plugged into <b>${esc(portLabel(n))}</b>: ${esc(d ? d.name : "device")}`)
             : T(`Débranché du ${esc(portLabel(n))}`, `Unplugged from ${esc(portLabel(n))}`));
  }
  if (hw.usbc) portKnown = act;
}

// ---------------------------------------------------------------- inventaire détaillé (mémoire, SSD, matériel)
// Les phrases qui contiennent des valeurs sont écrites dans les deux langues ici ; les libellés fixes passent par i18n.js.
const T = (fr, en) => LANG === "en" ? en : fr;
let invTs = 0;
const EXPLAIN_KEY = { app: "app", wired: "wired", compressed: "compressed", cached: "cached", other: "used", free: "used" };
const legend = parts => parts.map(x => `<span${x.key && EXPLAIN_KEY[x.key] ? ` data-explain="${EXPLAIN_KEY[x.key]}"` : ""}><i style="background:${x.c}"></i>${esc(x.label)} <b>${fmtBytes(x.bytes)}</b></span>`).join("");
const plural = (n, fr, en) => n > 1 ? T(fr + "s", en + "s") : T(fr, en);
function renderInv(s) {
  const inv = s.inv;
  if (!inv || !inv.ts || inv.ts === invTs) return;
  invTs = inv.ts;
  // mémoire
  const mem = inv.mem;
  if (mem && mem.total) {
    const col = { app: C.cobalt, wired: C.gpu, compressed: C.amber, cached: C.teal, other: C.ink3, free: C.line };
    const parts = mem.parts.map(x => ({ ...x, c: col[x.key] }));
    $("#mem-comp").htmlIf = parts.map(x => `<i style="width:${100 * x.bytes / mem.total}%;background:${x.c}" title="${esc(x.label)}"></i>`).join("");
    $("#mem-legend").htmlIf = legend(parts);
    const cached = mem.parts.find(x => x.key === "cached").bytes, comp = mem.parts.find(x => x.key === "compressed").bytes;
    $("#mem-explain").txt = T(
      `Le cache de fichiers (${fmtBytes(cached)}) se libère tout seul dès qu'une appli a besoin de place : ce n'est pas de la mémoire perdue. `
      + (comp > 0 ? `La partie compressée loge ${fmtBytes(mem.compressed_raw)} de données dans ${fmtBytes(comp)} : le Mac se serre pour éviter d'écrire sur le SSD. ` : "")
      + "Seules les applis se récupèrent vraiment, en les fermant.",
      `The file cache (${fmtBytes(cached)}) is released on its own as soon as an app needs room: it isn't wasted memory. `
      + (comp > 0 ? `The compressed part holds ${fmtBytes(mem.compressed_raw)} of data in ${fmtBytes(comp)}: the Mac squeezes to avoid writing to the SSD. ` : "")
      + "Only app memory can really be recovered, by quitting apps.");
  }
  const grow = inv.growing || [];
  $("#mem-grow").htmlIf = grow.length ? grow.map(g => `<div class="grow-row"><span><b>${esc(g.name)}</b></span>
      <span class="up">${T(`+${fmtBytes(g.grow)} en ${g.minutes} min`, `+${fmtBytes(g.grow)} in ${g.minutes} min`)}</span><span>${fmtBytes(g.rss)}</span></div>`).join("")
    : `<p class="empty">${T("Rien d'anormal pour l'instant (il faut une dizaine de minutes de recul).", "Nothing unusual so far (it needs about ten minutes of data).")}</p>`;
  // SSD
  const v = inv.volumes;
  if (v && v.total) {
    const col = { Data: C.cobalt, System: C.gpu, Preboot: C.amber, Recovery: C.ink3, VM: C.teal, Update: C.red };
    const parts = v.volumes.filter(x => x.used > 50e6).map(x => ({ label: x.label, bytes: x.used, c: col[x.role] || C.ink3 }))
      .concat([{ label: "Libre", bytes: v.free, c: C.line }]);
    $("#vol-bar").htmlIf = parts.map(x => `<i style="width:${100 * x.bytes / v.total}%;background:${x.c}" title="${esc(x.label)}"></i>`).join("");
    $("#vol-legend").htmlIf = legend(parts);
    $("#vol-total").txt = T(`${fmtBytes(v.total)} au total`, `${fmtBytes(v.total)} in total`);
    const pre = v.volumes.find(x => x.role === "Preboot"), n = inv.snapshots || 0;
    $("#vol-note").txt = (v.preboot_big && pre ? T(
        `Le volume Démarrage (Preboot) pèse ${fmtBytes(pre.used)}. C'est macOS qui le gère (fichiers de démarrage, composants système téléchargés) : on ne peut rien y supprimer à la main sans risque. Il se réduit parfois après une mise à jour de macOS ou un redémarrage. `,
        `The Preboot volume takes ${fmtBytes(pre.used)}. macOS manages it (startup files, downloaded system components): nothing in it can be safely deleted by hand. It sometimes shrinks after a macOS update or a restart. `) : "")
      + (n ? T(`${n} instantané${n > 1 ? "s" : ""} Time Machine local en plus : macOS les efface tout seul quand la place manque. `,
               `${n} local Time Machine snapshot${n > 1 ? "s" : ""} on top: macOS deletes them on its own when space runs low. `)
           : T("Aucun instantané Time Machine local. ", "No local Time Machine snapshot. "))
      + T("Seule la partie « Tes données et tes applis » se nettoie avec l'analyse ci-dessous.", "Only the \"Your data and apps\" part can be cleaned with the scan below.");
  }
  // Wi-Fi
  const w = inv.wifi;
  if (w) {
    const bars = w.snr == null ? 0 : w.snr >= 40 ? 4 : w.snr >= 25 ? 3 : w.snr >= 15 ? 2 : 1;
    const q = { excellente: T("excellente", "excellent"), bonne: T("bonne", "good"), moyenne: T("moyenne", "fair"), faible: T("faible", "weak") }[w.quality] || "—";
    $("#hw-wifi").htmlIf = !w.connected ? `<p class="empty">${T("Wi-Fi non connecté.", "Wi-Fi not connected.")}</p>` : `
      <div class="kv"><span>Qualité du signal</span><b><span class="sig">${[1, 2, 3, 4].map(i => `<i class="${i <= bars ? "on" : ""}" style="height:${i * 3 + 2}px"></i>`).join("")}</span>${q}</b></div>
      <div class="kv"><span>Signal / bruit</span><b>${w.signal} dBm / ${w.noise} dBm (${T("marge", "margin")} ${w.snr} dB)</b></div>
      <div class="kv"><span>Débit de la liaison</span><b>${w.rate ? nf(w.rate, 0) + T(" Mbit/s", " Mbps") : "—"}</b></div>
      <div class="kv"><span>Bande et canal</span><b>${w.band_ghz ? w.band_ghz + " GHz" : "—"} · ${T("canal", "channel")} ${w.channel ?? "—"} · ${w.width_mhz ?? "—"} MHz</b></div>
      <div class="kv"><span>Norme</span><b>${esc(w.phy || "—")}${/ax/.test(w.phy || "") ? " (Wi-Fi 6)" : /ac/.test(w.phy || "") ? " (Wi-Fi 5)" : ""}</b></div>
      <div class="kv"><span>Sécurité</span><b>${esc(w.security || "—")}</b></div>
      <p class="hint">${w.snr != null && w.snr < 25
        ? T("Marge faible : rapproche-toi de la box ou évite les murs épais pour gagner en débit et en stabilité.", "Low margin: move closer to the router or avoid thick walls to gain speed and stability.")
        : T("Marge correcte : le Wi-Fi n'est pas le point faible.", "Good margin: Wi-Fi isn't the weak point.")}</p>`;
  }
  // Bluetooth
  const bt = inv.bluetooth;
  if (bt) {
    const batt = d => Object.entries(d.battery || {}).filter(([, x]) => x != null).map(([k, x]) => `${k === "main" ? "" : k + " "}${x} %`).join(" · ");
    $("#hw-bt").htmlIf = `<div class="kv"><span>État</span><b>${bt.on ? T("Activé", "On") : T("Désactivé", "Off")}</b></div>`
      + (bt.devices.length ? bt.devices.map(d => `<div class="kv"><span>${esc(d.name)}${d.connected ? "" : ` <small>${T("(pas connecté)", "(not connected)")}</small>`}</span><b>${esc(batt(d)) || (d.connected ? T("connecté", "connected") : "—")}</b></div>`).join("")
        : `<p class="hint">${bt.on ? T("Aucun appareil associé.", "No paired device.")
          : T("Désactivé : ça économise un peu de batterie. Les appareils associés apparaîtront ici quand tu le rallumeras.", "Off: it saves a little battery. Paired devices will show up here when you turn it back on.")}</p>`);
  }
  // écrans
  const ds = inv.displays || [];
  $("#hw-disp").htmlIf = ds.length ? ds.map(d => `
      <div class="kv"><span>${d.internal ? T("Écran intégré", "Built-in display") : esc(d.name || T("Écran externe", "External display"))}${d.main ? ` <small>${T("(principal)", "(main)")}</small>` : ""}</span><b>${d.hz ? nf(d.hz, 0) + " Hz" : ""}</b></div>
      <div class="kv"><span>Pixels réels</span><b>${esc(d.pixels || "—")}</b></div>
      <div class="kv"><span>Affichage comme</span><b>${esc(d.looks_like || "—")}</b></div>`).join("")
    : `<p class="empty">${T("Aucun écran détecté.", "No display detected.")}</p>`;
  // réglages d'énergie
  const pw = inv.power;
  if (pw) {
    const sl = m => m ? `${m} min` : T("jamais", "never");
    const col = (x, lbl) => x ? `<div class="kv"><span>${lbl}</span><b>${T("veille", "sleep")} ${sl(x.system_sleep)} · ${T("écran", "display")} ${sl(x.display_sleep)}${x.lowpower ? T(" · économie d'énergie", " · low power") : ""}</b></div>` : "";
    $("#hw-pow").htmlIf = col(pw.battery, T("Sur batterie", "On battery")) + col(pw.ac, T("Sur secteur", "On power adapter"))
      + `<p class="hint">${pw.battery && pw.battery.lowpower
        ? T("Le mode économie d'énergie est actif sur batterie : bonne autonomie, un peu moins de puissance.", "Low Power Mode is on when on battery: better battery life, a little less speed.")
        : T("Sur batterie, le mode économie d'énergie gagnerait de l'autonomie.", "On battery, Low Power Mode would add battery life.")}</p>`;
  }
}

// ---------------------------------------------------------------- mémoire : verdict, conseils, nettoyage réel
// Honnêteté : le seul vrai gain vient des applis fermées. La purge (option) ne vide que le cache de fichiers,
// que macOS reremplit ensuite ; elle est donc décochée par défaut et son effet est affiché à part.
let lastApps = null;
const MB = 1024 ** 2;
function memState() {
  const s = last; if (!s) return null;
  const m = s.mem, im = s.inv && s.inv.mem, r = im && im.rates;
  const part = k => im ? (im.parts.find(x => x.key === k) || {}).bytes || 0 : 0;
  const total = m.total || (im && im.total) || 0;
  const swapRate = r ? (r.swapout || 0) : null;
  const comp = part("compressed"), compRatio = total ? comp / total : 0;
  const apps = lastApps ? lastApps.apps : [];
  const growingPids = new Set(((s.inv && s.inv.growing) || []).map(g => g.pid));
  const idle = apps.filter(a => a.quittable && !a.active && a.cpu < 1 && a.rss >= 250 * MB);
  const leaking = apps.filter(a => a.quittable && growingPids.has(a.pid));
  const level = (m.pressure_level >= 2 || (swapRate != null && swapRate > 100 * MB)) ? "bad"
    : (m.pressure_level === 1 || (swapRate != null && swapRate > 10 * MB) || compRatio > 0.25) ? "warn" : "ok";
  return { m, im, r, total, swapRate, comp, compRatio, apps, idle, leaking, level };
}
function cleanCandidates(st) {
  const map = new Map();
  for (const a of st.idle) map.set(a.pid, { ...a, why: T("endormie", "idle") });
  for (const a of st.leaking) if (!a.active) map.set(a.pid, { ...a, why: T("fuite probable", "likely leak") });
  if (st.level !== "ok") for (const a of st.apps) if (a.quittable && !a.active && a.rss >= 150 * MB && !map.has(a.pid)) map.set(a.pid, { ...a, why: T("en arrière-plan", "in background") });
  return [...map.values()].sort((a, b) => b.rss - a.rss);
}
function renderVerdict() {
  const st = memState(); if (!st) return;
  const box = $("#mem-verdict"); box.cn = (box.getAttribute("class") || "").replace(/\b(ok|warn|bad)\b/g, "").trim() + " " + st.level;
  const cand = cleanCandidates(st), gain = cand.reduce((t, a) => t + a.rss, 0);
  $("#mv-title").txt = { ok: T("Ta mémoire va bien", "Your memory is fine"), warn: T("Ta mémoire est serrée", "Your memory is tight"), bad: T("Ta mémoire manque", "Your Mac is short of memory") }[st.level];
  $("#mv-text").txt = {
    ok: T("Il reste de la marge. Une RAM qui paraît presque pleine est normale : macOS garde des fichiers en cache et les rend dès qu'il faut.",
          "There's room to spare. RAM that looks almost full is normal: macOS keeps files in cache and gives the space back when needed."),
    warn: T("Le Mac compresse pour tout faire tenir. Ça fonctionne, mais il peut ralentir par moments. Fermer ce qui ne sert pas lui redonne de l'air.",
            "The Mac is compressing to make everything fit. It works, but may slow down at times. Quitting what you don't use gives it room."),
    bad: T("Le Mac écrit de la mémoire sur le SSD pour faire de la place : c'est ce qui le rend lent. Ferme une grosse appli pour le soulager tout de suite.",
           "The Mac is writing memory to the SSD to make room: that's what slows it down. Quit a big app to relieve it right away."),
  }[st.level];
  const g = (id, val, sub, cls) => { const el = $("#" + id); el.txt = val; el.parentElement.cn = "gauge " + (cls || ""); $("#" + id + "-s").txt = sub; };
  const pl = st.m.pressure_level ?? 0;
  g("mv-press", st.m.pressure_pct == null ? "—" : nf(st.m.pressure_pct) + " %",
    [T("normale", "normal"), T("élevée", "high"), T("critique", "critical")][pl] || "", ["ok", "warn", "bad"][pl]);
  g("mv-swap", st.swapRate == null ? "…" : st.swapRate < MB ? T("aucune", "none") : fmtBytes(st.swapRate) + T("/min", "/min"),
    st.swapRate == null ? T("mesure en cours (20 s)", "measuring (20 s)") : T(`swap occupé : ${fmtBytes(st.m.swap_used || 0)}`, `swap in use: ${fmtBytes(st.m.swap_used || 0)}`),
    st.swapRate == null ? "" : st.swapRate > 100 * MB ? "bad" : st.swapRate > 10 * MB ? "warn" : "ok");
  g("mv-comp", st.im ? fmtBytes(st.comp) : "…", st.im ? T(`${nf(st.compRatio * 100)} % de la RAM`, `${nf(st.compRatio * 100)}% of RAM`) : "",
    st.compRatio > 0.35 ? "bad" : st.compRatio > 0.25 ? "warn" : "ok");
  g("mv-free", lastApps ? fmtBytes(gain) : "…", lastApps ? (cand.length ? T(`${cand.length} appli${cand.length > 1 ? "s" : ""} à fermer sans risque`, `${cand.length} app${cand.length > 1 ? "s" : ""} safe to quit`) : T("rien qui dort en arrière-plan", "nothing idle in background")) : "", "");
  // conseils
  const todo = [];
  if (cand.length) todo.push({ t: T(`Fermer ${cand.length} appli${cand.length > 1 ? "s" : ""} qui ne servent pas (${cand.slice(0, 3).map(a => a.name).join(", ")}${cand.length > 3 ? "…" : ""})`, `Quit ${cand.length} unused app${cand.length > 1 ? "s" : ""} (${cand.slice(0, 3).map(a => a.name).join(", ")}${cand.length > 3 ? "…" : ""})`),
    s: T(`Gain réel d'environ ${fmtBytes(gain)}, rendu tout de suite.`, `Real gain of about ${fmtBytes(gain)}, freed right away.`), btn: `<button class="primary small" data-memclean>${T("Libérer", "Free up")}</button>` });
  for (const a of st.leaking) todo.push({ t: T(`Redémarrer ${a.name} : sa mémoire grossit sans arrêt`, `Restart ${a.name}: its memory keeps growing`),
    s: T("La quitter puis la rouvrir rend toute la mémoire accumulée.", "Quitting and reopening it gives back all the memory it built up."), btn: `<button class="ghost small" data-mquit="${a.pid}">${T("Quitter", "Quit")}</button>` });
  if (st.level !== "ok") { const big = st.apps.filter(a => a.quittable).sort((a, b) => b.rss - a.rss)[0];
    if (big && !cand.some(c => c.pid === big.pid)) todo.push({ t: T(`${big.name} est l'appli qui prend le plus (${fmtBytes(big.rss)})`, `${big.name} uses the most (${fmtBytes(big.rss)})`),
      s: T("Si tu ne t'en sers pas, la fermer soulage le plus. Pense à enregistrer avant.", "If you're not using it, quitting it helps the most. Save your work first."), btn: `<button class="ghost small" data-mquit="${big.pid}">${T("Quitter", "Quit")}</button>` }); }
  if (st.level === "ok" && (st.m.swap_used || 0) > 1024 * MB) todo.push({ t: T(`Le swap garde ${fmtBytes(st.m.swap_used)} sur le SSD`, `Swap still holds ${fmtBytes(st.m.swap_used)} on the SSD`),
    s: T("Ce n'est pas grave tant qu'il n'écrit plus. Un redémarrage du Mac le remet à zéro.", "Not a problem while it isn't writing. Restarting the Mac resets it."), btn: "" });
  if (!todo.length) todo.push({ t: T("Rien à faire : ta mémoire travaille normalement.", "Nothing to do: your memory is working normally."),
    s: T("Garder des applis ouvertes ne coûte rien tant que la pression reste verte.", "Keeping apps open costs nothing while pressure stays green."), btn: `<button class="ghost small" data-memclean>${T("Libérer quand même…", "Free up anyway…")}</button>` });
  const html = todo.map(x => `<div class="todo"><div>${esc(x.t)}<small>${esc(x.s)}</small></div>${x.btn}</div>`).join("");
  const tb = $("#mv-todo"); if (tb.dataset.sig !== html) { tb.dataset.sig = html; tb.innerHTML = html; }
}
document.addEventListener("click", e => {
  const ex = e.target.closest("[data-explain]");
  if (ex) { const d = $("#ex-" + ex.dataset.explain); if (d) { d.open = true; d.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "center" }); d.classList.remove("flash"); void d.offsetWidth; d.classList.add("flash"); } return; }
  if (e.target.closest("[data-memclean]")) { memClean(); return; }
  const q = e.target.closest("[data-mquit]");
  if (q && lastApps) quitApp(lastApps.apps.find(a => a.pid === +q.dataset.mquit), false);
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function memClean() {
  if (!lastApps) await loadApps();
  const st = memState(); if (!st) return;
  const cand = cleanCandidates(st);
  const ok = await modal(T("Libérer de la mémoire", "Free up memory"),
    (cand.length ? `<p>${T("Ces applis ne travaillent pas en ce moment. Les fermer rend vraiment leur mémoire :", "These apps aren't doing anything right now. Quitting them really gives their memory back:")}</p>
      <div class="clean-list">${cand.map(a => `<label><input type="checkbox" data-clean="${a.pid}" checked> <span>${esc(a.name)} <small>${esc(a.why)}</small></span><b>${fmtBytes(a.rss)}</b></label>`).join("")}</div>
      <p class="hint">${T("Chaque appli se ferme normalement et peut te demander d'enregistrer. Rien n'est supprimé.", "Each app quits normally and may ask you to save. Nothing is deleted.")}</p>`
      : `<p>${T("Aucune appli ne dort en arrière-plan. Celles qui restent sont en train de servir : les fermer te ferait perdre ce que tu fais.", "No app is idle in the background. The others are in use: quitting them would lose what you're doing.")}</p>`)
    + `<label class="clean-purge"><input type="checkbox" id="clean-purge"> <span>${T("Vider aussi le cache de fichiers", "Also clear the file cache")}
       <small>${T("Gain visible mais temporaire : macOS le reremplit en quelques minutes. Il demande ton mot de passe.", "Visible but temporary gain: macOS refills it within minutes. It asks for your password.")}</small></span></label>`,
    [{ label: T("Annuler", "Cancel"), value: false }, { label: T("Libérer", "Free up"), value: true, cls: "primary" }]);
  if (!ok) return;
  const pids = $$("[data-clean]").filter(c => c.checked).map(c => +c.dataset.clean);
  const doPurge = $("#clean-purge").checked;
  if (!pids.length && !doPurge) return;
  const before = { used: last.mem.used, press: last.mem.pressure_pct, swap: last.mem.swap_used };
  const res = $("#mv-result"); res.hidden = false; res.cn = "clean-result";
  res.txt = T("Fermeture des applis…", "Quitting apps…");
  let quit = 0;
  for (const pid of pids) { const r = await post("/api/quit-app", { pid, force: false }); if (r.ok) { quit++; pendingQuit.set(pid, Date.now()); } }
  // attendre que les applis soient vraiment parties (10 s maxi), puis que la mesure suive
  for (let i = 0; i < 10 && pids.length; i++) { await sleep(1000); await loadApps(); if (!lastApps.apps.some(a => pids.includes(a.pid))) break; }
  await sleep(2500);
  const mid = { used: last.mem.used, press: last.mem.pressure_pct };
  let purgeTxt = "";
  if (doPurge) {
    res.txt = T("Vidage du cache (macOS demande ton mot de passe)…", "Clearing the cache (macOS asks for your password)…");
    const r = await post("/api/purge", { confirm: "PURGE" });
    purgeTxt = r.ok ? T(` Cache vidé : ${fmtBytes(Math.max(0, r.freed))} rendus disponibles pour l'instant.`, ` Cache cleared: ${fmtBytes(Math.max(0, r.freed))} made available for now.`)
      : T(` Cache non vidé (${r.msg}).`, ` Cache not cleared (${r.msg}).`);
    await sleep(2000);
  }
  const still = lastApps ? lastApps.apps.filter(a => pids.includes(a.pid)).map(a => a.name) : [];
  const freed = before.used - mid.used;
  res.cn = "clean-result " + (freed > 50 * MB ? "ok" : "");
  res.innerHTML = `<b>${freed > 50 * MB ? T(`${fmtBytes(freed)} libérés`, `${fmtBytes(freed)} freed`) : T("Peu de mémoire libérée", "Little memory freed")}</b>
    <span>${T(`Mémoire utilisée : ${fmtBytes(before.used)} → ${fmtBytes(mid.used)}. Pression : ${nf(before.press)} % → ${nf(last.mem.pressure_pct)} %.`, `Memory used: ${fmtBytes(before.used)} → ${fmtBytes(mid.used)}. Pressure: ${nf(before.press)}% → ${nf(last.mem.pressure_pct)}%.`)}
    ${quit ? T(` ${quit} appli${quit > 1 ? "s" : ""} fermée${quit > 1 ? "s" : ""}.`, ` ${quit} app${quit > 1 ? "s" : ""} quit.`) : ""}${esc(purgeTxt)}
    ${still.length ? T(` Encore ouverte${still.length > 1 ? "s" : ""} (elle attend peut-être que tu enregistres) : ${esc(still.join(", "))}.`, ` Still open (may be waiting for you to save): ${esc(still.join(", "))}.`) : ""}</span>`;
  if (freed > 50 * MB) toast(T(`Mémoire libérée : <span class="freed">${fmtBytes(freed)}</span>`, `Memory freed: <span class="freed">${fmtBytes(freed)}</span>`), "ok");
}

// ---------------------------------------------------------------- schémas « synoptique » (même principe que la page Énergie)
// Des ronds reliés par des tuyaux ; des points y circulent, d'autant plus nombreux que le flux est fort.
const syns = [];
function synoptic(svg, view, N, L) {
  const s = { view, n: {}, links: {}, st: {}, dots: [] };
  const curve = (a, b) => { const dx = (b.x - a.x) * 0.45; return `M${a.x + a.r + 4} ${a.y} C${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x - b.r - 4} ${b.y}`; };
  for (const k in L) s.links[k] = svgEl("path", { class: "link", d: typeof L[k] === "string" ? L[k] : curve(N[L[k][0]], N[L[k][1]]) }, svg);
  s.layer = svgEl("g", {}, svg);
  for (const k in N) {
    const o = N[k], g = svgEl("g", { class: "vnode" }, svg);
    const c = svgEl("circle", { class: "node", cx: o.x, cy: o.y, r: o.r }, g);
    svgEl("path", { class: "ico", d: o.ico, transform: `translate(${o.x} ${o.y})` }, g);
    const tx = o.side === "right" ? o.x + o.r + 14 : o.side === "left" ? o.x - o.r - 14 : o.x;
    const anchor = o.side === "right" ? "start" : o.side === "left" ? "end" : "middle";
    const ys = o.side ? [o.y - 16, o.y + 10, o.y + 30] : [o.y + o.r + 22, o.y + o.r + 50, o.y + o.r + 70];
    const t = svgEl("text", { x: tx, y: ys[0], style: `text-anchor:${anchor}` }, g); t.txt = o.label;
    const w = svgEl("text", { class: "w", x: tx, y: ys[1], style: `text-anchor:${anchor}` }, g);
    const sub = svgEl("text", { class: "s", x: tx, y: ys[2], style: `text-anchor:${anchor}` }, g);
    s.n[k] = { g, c, t, w, sub };
  }
  syns.push(s);
  return s;
}
// un flux de points sur un tuyau : rate = points par seconde, rev = sens inverse, cool = couleur froide
function synStream(s, id, link, rate, rev = false, cool = false) { s.st[id] = { link, rate: REDUCED ? 0 : Math.min(6, Math.max(0, rate || 0)), rev, cool }; }
function synFrame(s, dt) {
  for (const id in s.st) {
    const x = s.st[id];
    if (x.rate > 0 && Math.random() < x.rate * dt) {
      const p = s.links[x.link];
      s.dots.push({ p, len: p.getTotalLength(), t: 0, rev: x.rev, el: svgEl("circle", { class: "dot" + (x.cool ? " cool" : ""), r: 3.4 }, s.layer) });
    }
  }
  s.dots = s.dots.filter(d => {
    d.t += dt * 0.8;
    if (d.t >= 1) { d.el.remove(); return false; }
    const pt = d.p.getPointAtLength(d.len * (d.rev ? 1 - d.t : d.t));
    d.el.setAttribute("cx", pt.x); d.el.setAttribute("cy", pt.y); return true;
  });
}
const synBusy = () => syns.some(s => s.view === view && (s.dots.length > 0 || Object.values(s.st).some(x => x.rate > 0)));
const ioRate = bps => bps > 1e5 ? Math.log10(bps) - 4 : 0;       // 1 Mo/s ≈ 2 points/s, 100 Mo/s ≈ 4
const wRate = w => w > 0.05 ? 0.5 + w * 1.2 : 0;                   // watts → points/s

// --- Stockage : où va ton SSD
const synDisk = $("#syn-disk") && synoptic($("#syn-disk"), "storage", {
  apps: { x: 130, y: 150, r: 40, label: "Tes applis", ico: "M-14 -14h12v12h-12zM2 -14h12v12h-12zM-14 2h12v12h-12zM2 2h12v12h-12z" },
  ssd: { x: 430, y: 150, r: 46, label: "SSD", ico: "M-18 -12h36v24h-36zM-12 -6h8M-12 0h8M-12 6h8M4 -6h8v12h-8z" },
  data: { x: 760, y: 50, r: 36, side: "right", label: "Tes données et tes applis", ico: "M-14 -10h10l4 4h14v16h-28z" },
  sys: { x: 760, y: 150, r: 36, side: "right", label: "macOS et système", ico: "M-12 -12h24v24h-24zM-6 -6h12v12h-12z" },
  free: { x: 760, y: 250, r: 36, side: "right", label: "Place libre", ico: "M-14 -10h28v20h-28zM-6 0h12" },
  ext: { x: 130, y: 340, r: 34, side: "right", label: "Disque externe", ico: "M-14 -8h28v16h-28zM-8 3h.01M-3 3h10" },
}, { io: ["apps", "ssd"], data: ["ssd", "data"], sys: ["ssd", "sys"], free: ["ssd", "free"], ext: "M88 150 C28 150 28 340 92 340" });
if (synDisk) { synDisk.n.ext.g.style.display = "none"; synDisk.links.ext.style.display = "none"; }
function renderSynDisk(s) {
  if (!synDisk) return;
  const d = s.disk || {}, n = synDisk.n, r = d.read_bps || 0, w = d.write_bps || 0;
  synStream(synDisk, "read", "io", ioRate(r), true, true);
  synStream(synDisk, "write", "io", ioRate(w));
  synDisk.links.io.setCls("link" + (r + w > 1e5 ? " on" : ""));
  n.apps.c.setCls("node on");
  n.apps.w.txt = r + w > 1e6 ? T("au travail", "busy") : T("au calme", "quiet");
  n.apps.sub.txt = T(`lecture ${fmtRate(r)} · écriture ${fmtRate(w)}`, `read ${fmtRate(r)} · write ${fmtRate(w)}`);
  const v = (s.inv || {}).volumes;
  if (!v || !v.total) return;
  const data = (v.volumes.find(x => x.role === "Data") || {}).used || 0, pre = (v.volumes.find(x => x.role === "Preboot") || {}).used || 0;
  const sys = v.volumes.filter(x => x.role !== "Data").reduce((t, x) => t + (x.used || 0), 0), used = v.total - v.free, ff = v.free / v.total;
  n.ssd.t.txt = `SSD · ${Math.round(v.total / 1e9)} ${U.G}`;
  n.ssd.w.txt = T(`${fmtBytes(used)} utilisés`, `${fmtBytes(used)} used`);
  n.ssd.sub.txt = T(`plein à ${nf(100 * used / v.total)} %`, `${nf(100 * used / v.total)}% full`);
  n.ssd.c.setCls("node " + (ff > 0.2 ? "on" : ff > 0.1 ? "warn" : "bad"));
  n.data.w.txt = fmtBytes(data); n.data.sub.txt = T("ce que l'analyse peut nettoyer", "what the scan can clean");
  n.sys.w.txt = fmtBytes(sys); n.sys.sub.txt = pre ? T(`dont démarrage (Preboot) ${fmtBytes(pre)}`, `incl. startup (Preboot) ${fmtBytes(pre)}`) : T("géré par macOS", "managed by macOS");
  n.free.w.txt = fmtBytes(v.free);
  n.free.sub.txt = ff > 0.2 ? T("de la marge", "plenty of room") : ff > 0.1 ? T("ça se resserre", "getting tight") : T("presque plein : fais le ménage", "almost full: clean up");
  n.free.c.setCls("node " + (ff > 0.2 ? "on" : ff > 0.1 ? "warn" : "bad"));
  n.data.c.setCls("node on"); n.sys.c.setCls("node");
  // l'épaisseur des tuyaux suit la place occupée
  for (const [k, b, cls] of [["data", data, " on"], ["sys", sys, " sys"], ["free", v.free, " cool"]]) {
    synDisk.links[k].setCls("link" + cls); synDisk.links[k].style.strokeWidth = (3 + 12 * b / v.total).toFixed(1);
  }
  $("#syn-disk-head").txt = T(`${fmtBytes(v.free)} libres`, `${fmtBytes(v.free)} free`);
}

// --- Énergie et capteurs : où part l'énergie de la puce
const synChip = $("#syn-chip") && synoptic($("#syn-chip"), "energy", {
  cpu: { x: 250, y: 50, r: 32, side: "left", label: "Processeur (CPU)", ico: "M-10 -10h20v20h-20zM-5 -5h10v10h-10zM-10 -4h-4M-10 4h-4M10 -4h4M10 4h4M-4 -10v-4M4 -10v-4M-4 10v4M4 10v4" },
  gpu: { x: 250, y: 150, r: 32, side: "left", label: "Graphisme (GPU)", ico: "M-14 -9h28v18h-28zM-8 -3h6v6h-6zM3 -3h5M3 3h5" },
  oth: { x: 250, y: 250, r: 32, side: "left", label: "Mémoire et Neural Engine", ico: "M-14 -7h28v14h-28zM-8 -7v14M-2 -7v14M4 -7v14M10 -7v14" },
  chip: { x: 500, y: 150, r: 44, label: "Puce M2", ico: "M-13 -13h26v26h-26zM-7 -7h14v14h-14zM-13 -5h-5M-13 5h-5M13 -5h5M13 5h5M-5 -13v-5M5 -13v-5M-5 13v5M5 13v5" },
  heat: { x: 700, y: 150, r: 38, label: "Chaleur", ico: "M-3 -14a3 3 0 0 1 6 0v14a7 7 0 1 1 -6 0zM0 -4v10" },
  fan: { x: 890, y: 150, r: 38, label: "Ventilateur", ico: "M0 0c-2 -6 0 -13 6 -14c2 5 -1 10 -6 14zM0 0c6 -2 13 0 14 6c-5 2 -10 -1 -14 -6zM0 0c2 6 0 13 -6 14c-2 -5 1 -10 6 -14zM0 0c-6 2 -13 0 -14 -6c5 -2 10 1 14 6z" },
}, { cpu: ["cpu", "chip"], gpu: ["gpu", "chip"], oth: ["oth", "chip"], heat: ["chip", "heat"], fan: ["heat", "fan"] });
function renderSynChip(s) {
  if (!synChip) return;
  const p = s.power || {}, n = synChip.n, tc = (s.temp || {}).cpu, fan = (s.fans || [])[0];
  const oth = (p.ram || 0) + (p.ane || 0), w2 = v => v == null ? "—" : nf(v, 2) + " W";
  n.cpu.w.txt = w2(p.cpu); n.gpu.w.txt = w2(p.gpu); n.oth.w.txt = w2(oth);
  n.cpu.sub.txt = T("calculs, applis", "computing, apps"); n.gpu.sub.txt = T("écran, vidéo, jeux", "display, video, games"); n.oth.sub.txt = T("RAM et IA intégrée", "RAM and built-in AI");
  n.chip.w.txt = fmtW(p.chip);
  n.chip.sub.txt = T(`machine entière ${fmtW(p.sys)}`, `whole machine ${fmtW(p.sys)}`);
  n.heat.w.txt = tc == null ? "—" : `${nf(tc)} °C`;
  n.heat.sub.txt = tc == null ? "" : tc < 70 ? T("au frais", "cool") : tc < 90 ? T("chaud, normal en plein travail", "warm, normal under load") : T("très chaud : le Mac va ralentir", "very hot: the Mac will slow down");
  n.fan.w.txt = !fan ? "—" : fan.rpm ? `${nf(fan.rpm)} tr/min` : T("à l'arrêt", "stopped");
  n.fan.sub.txt = !fan ? T("aucun détecté", "none detected") : fan.rpm ? T(`${nf(100 * fan.rpm / (fan.max_rpm || 1))} % du maximum`, `${nf(100 * fan.rpm / (fan.max_rpm || 1))}% of max`) : T("refroidi sans bruit", "cooled silently");
  for (const k of ["cpu", "gpu", "oth"]) { const v = k === "oth" ? oth : p[k]; synStream(synChip, k, k, wRate(v)); synChip.links[k].setCls("link" + (v > 0.05 ? " on" : "")); n[k].c.setCls("node" + (v > 0.05 ? " on" : "")); }
  synStream(synChip, "heat", "heat", wRate(p.chip)); synChip.links.heat.setCls("link" + (p.chip > 0.05 ? " on" : ""));
  const fr = fan && fan.rpm ? fan.rpm / (fan.max_rpm || 1) : 0;
  synStream(synChip, "fan", "fan", fr ? 1 + fr * 5 : 0, false, true); synChip.links.fan.setCls("link" + (fr ? " cool" : ""));
  n.chip.c.setCls("node on");
  n.heat.c.setCls("node " + (tc == null ? "" : tc < 70 ? "on" : tc < 90 ? "warn" : "bad"));
  n.fan.c.setCls("node" + (fr ? " on" : ""));
  $("#syn-chip-head").txt = tc == null ? "" : T(`Processeur à ${nf(tc)} °C`, `CPU at ${nf(tc)} °C`);
}

// ---------------------------------------------------------------- tout ce qui est branché sur le Mac
const btBatt = d => Object.entries(d.battery || {}).filter(([, x]) => x != null)
  .map(([k, x]) => `${{ main: "", left: T("gauche ", "left "), right: T("droite ", "right "), case: T("boîtier ", "case ") }[k] ?? k + " "}${x} %`).join(" · ");
const fmtLink = b => !b ? null : b >= 1e9 ? `${nf(b / 1e9, b % 1e9 ? 1 : 0)} Gbit/s` : `${nf(b / 1e6)} Mbit/s`;
const KIND_EN = { "audio": "audio", "communication": "communication", "clavier, souris ou manette": "keyboard, mouse or controller", "photo / téléphone": "photo / phone",
  "imprimante": "printer", "stockage": "storage", "hub USB": "USB hub", "lecteur de carte": "card reader", "caméra": "camera", "sans fil": "wireless", "multifonction": "multifunction" };
// liste à plat des appareils USB et Thunderbolt, enrichie de ce que dit le registre matériel (type, vitesse, courant)
function pluggedDevices(s) {
  const hw = s.hw || {}, inv = s.inv || {}, reg = inv.usb || [], out = [];
  const walk = (l, depth) => l.forEach(d => {
    const r = reg.find(x => x.name === d.name) || {};
    if (!r.hub && d.name && !/hub/i.test(d.name)) out.push({ name: d.name, vendor: d.vendor || r.vendor, kind: r.kind, speed: d.speed || fmtLink(r.speed_bps),
      ma_req: d.ma_required, ma_av: d.ma_available, disk: d.disk, bus: "USB" });
    walk(d.children || [], depth + 1);
  });
  walk(hw.usb || [], 0);
  for (const p of hw.ports || []) for (const d of p.devices || []) if (d.name && !out.some(x => x.name === d.name))
    out.push({ name: d.name, vendor: d.vendor, speed: d.speed, bus: "Thunderbolt", port: p.id });
  // puissance réellement fournie par port : on la rattache à l'appareil, ou on crée « appareil en charge »
  const outs = (hw.battery || {}).power_out || [];
  const pos = (hw.usbc || []).filter(u => u.active && !(u.transports || []).some(t => /USB|CIO|DisplayPort/.test(t))  && !chargerOn(hw, u.port))
    .map(u => outs.find(o => String(o.port) === String(u.port)) || { port: u.port, w: 0, v: 0, a: 0, contract_w: 0 });
  for (const po of outs.filter(o => o.w > 0.05)) if (!pos.some(x => String(x.port) === String(po.port))) pos.push(po);
  for (const po of pos) {
    const d = out.find(x => x.port != null && String(x.port) === String(po.port)) || (out.length === 1 && pos.length === 1 ? out[0] : null);
    if (d) d.out = po;
    else out.push({ name: T("Appareil en charge", "Device charging"), bus: "USB-C", port: po.port, out: po, chargeOnly: true });
  }
  // iPhone / iPad reconnu (lu par bin/iphoneinfo) : son nom et sa batterie remplacent « Appareil en charge »
  const ip = hw.iphone;
  if (ip) {
    const d = out.find(x => x.chargeOnly) || out.find(x => x.out);
    if (d) {
      d.phone = ip;
      if (ip.state === "ok") { d.name = ip.name || ip.product || d.name; d.chargeOnly = false; }
    }
  }
  return out;
}
// le port où est branché le chargeur du Mac n'est pas un « appareil »
const chargerOn = (hw, port) => { const b = hw.battery || {}; return !!(b.plugged && b.adapter && !(b.power_out || []).some(o => String(o.port) === String(port) && o.w > 0.05)) && (hw.usbc || []).filter(u => u.active).length === 1; };
const mAtoW = ma => ma != null ? nf(5 * ma / 1000, 1) + " W" : null;   // les appareils USB sont alimentés en 5 V
function renderPlugged(s) {
  const inv = s.inv || {}, devs = pluggedDevices(s), disks = inv.ext_disks || [], bt = inv.bluetooth, tc = inv.typec || [];
  const btOn = bt && bt.on ? bt.devices.filter(d => d.connected) : [];
  const ext = (inv.displays || []).filter(d => !d.internal);
  const card = (ico, title, sub, rows) => `<div class="plug"><div class="plug-ico">${ico}</div><div><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}
      <div class="plug-kv">${rows.filter(r => r[1] != null && r[1] !== "").map(([k, v]) => `<span>${k}</span><b>${esc(String(v))}</b>`).join("")}</div></div></div>`;
  const I = { usb: `<svg viewBox="0 0 24 24"><path d="M12 3v14M8 7l4-4 4 4M7 12h4M13 9h4M7 12v2a2 2 0 0 0 2 2h3M17 9v3a2 2 0 0 1-2 2h-3"/><circle cx="12" cy="19" r="2"/></svg>`,
    disk: `<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 14h.01M11 14h6"/></svg>`,
    bolt: `<svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M12.6 7.5l-2.4 4.2h3.6l-2.4 4.3"/></svg>`,
    bt: `<svg viewBox="0 0 24 24"><path d="M7 7l10 10-5 4V3l5 4L7 17"/></svg>`,
    scr: `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="1"/><path d="M8 20h8M12 16v4"/></svg>` };
  const html = []
    .concat(devs.map(d => card(d.out ? I.bolt : I.usb, d.name, [d.vendor, d.kind ? T(d.kind, KIND_EN[d.kind] || d.kind) : null].filter(Boolean).join(" · "), [
      [T("Branché en", "Connected via"), d.bus + (d.port ? ` · ${portLabel(d.port).toLowerCase()}` : "")],
      [T("Le Mac lui donne", "The Mac gives it"), d.out ? (d.out.w > 0.05 ? `${nf(d.out.w, 1)} W (${nf(d.out.v, 2)} V · ${nf(d.out.a, 2)} A)` : T("rien pour l'instant (charge finie ou en pause)", "nothing right now (charged or paused)")) : null],
      [T("Puissance accordée", "Power granted"), d.out && d.out.contract_w ? T(`${nf(d.out.contract_w, 0)} W au plus (${nf(d.out.cfg_v, 0)} V · ${nf(d.out.cfg_a, 1)} A)`, `up to ${nf(d.out.contract_w, 0)} W (${nf(d.out.cfg_v, 0)} V · ${nf(d.out.cfg_a, 1)} A)`) : null],
      [T("Modèle", "Model"), d.phone && d.phone.product ? phoneModel(d.phone.product) + (d.phone.ios ? ` · iOS ${d.phone.ios}` : "") : null],
      [T("Sa batterie", "Its battery"), d.phone && d.phone.level != null ? `${d.phone.level} %` + (d.phone.charging ? T(" · en charge", " · charging") : d.phone.full ? T(" · pleine", " · full") : "") : null],
      [T("Santé de sa batterie", "Its battery health"), d.phone && d.phone.raw_max_mah && d.phone.design_mah ? T(`${nf(100 * d.phone.raw_max_mah / d.phone.design_mah, 1)} % (${d.phone.raw_max_mah} mAh sur ${d.phone.design_mah} d'origine)`, `${nf(100 * d.phone.raw_max_mah / d.phone.design_mah, 1)} % (${d.phone.raw_max_mah} of ${d.phone.design_mah} mAh)`) : null],
      [T("Cycles de charge", "Charge cycles"), d.phone && d.phone.cycles != null ? nf(d.phone.cycles) : null],
      [T("Température", "Temperature"), d.phone && d.phone.temp_centi != null ? `${nf(d.phone.temp_centi / 100, 1)} °C` : null],
      [T("Remarque", "Note"), d.phone && d.phone.state === "untrusted" ? T("touche « Se fier » sur le téléphone pour voir son nom et sa batterie", "tap “Trust” on the phone to see its name and battery")
        : d.phone && d.phone.state === "locked" ? T("déverrouille le téléphone pour voir son nom et sa batterie", "unlock the phone to see its name and battery")
        : d.chargeOnly ? T("pour voir son nom, déverrouille-le et touche « Se fier »", "to see its name, unlock it and tap “Trust”") : null],
      [T("Vitesse du lien", "Link speed"), d.speed],
      [T("Courant demandé", "Current requested"), d.ma_req != null ? `${d.ma_req} mA (≈ ${mAtoW(d.ma_req)})` : null],
      [T("Courant disponible", "Current available"), d.ma_av != null ? `${d.ma_av} mA (≈ ${mAtoW(d.ma_av)})` : null],
      [T("Disque", "Disk"), d.disk]])))
    .concat(disks.map(d => card(I.disk, d.name, T(`disque externe${d.ssd ? " SSD" : ""}`, `external ${d.ssd ? "SSD" : "disk"}`), [
      [T("Branché en", "Connected via"), d.protocol], [T("Taille", "Size"), d.size ? fmtBytes(d.size) : null]]
      .concat(d.volumes.map(v => [esc(v.name || "volume"), v.free != null ? T(`${fmtBytes(v.free)} libres sur ${fmtBytes(v.size)}`, `${fmtBytes(v.free)} free of ${fmtBytes(v.size)}`) + (v.fs ? ` · ${v.fs}` : "") : v.fs])))))
    .concat(btOn.map(d => card(I.bt, d.name, [T("Bluetooth", "Bluetooth"), d.kind].filter(Boolean).join(" · "), [[T("Batterie", "Battery"), btBatt(d) || T("non communiquée", "not reported")]])))
    .concat(ext.map(d => card(I.scr, d.name || T("Écran externe", "External display"), T("écran externe", "external display"), [
      [T("Définition", "Resolution"), d.pixels], [T("Affiché comme", "Looks like"), d.looks_like], [T("Fréquence", "Refresh rate"), d.hz ? nf(d.hz) + " Hz" : null]])));
  const actives = tc.filter(p => p.active);
  $("#plugged").htmlIf = html.length ? html.join("")
    : `<p class="empty">${T("Rien de branché pour l'instant (hors chargeur). Branche un téléphone, une clé ou un disque : il apparaît ici en quelques secondes, avec ses détails.", "Nothing plugged in right now (apart from the charger). Plug in a phone, a stick or a drive: it shows up here within seconds, with its details.")}</p>`;
  const oc = tc.reduce((t, p) => t + (p.power["Overcurrent Count"] || 0), 0);
  $("#plugged-note").txt = tc.length ? T(`Ports USB-C actifs : ${actives.length} sur ${tc.length}. Surintensités relevées par les ports : ${oc}${oc ? " : essaie un autre câble ou appareil." : ", tout va bien."}`,
    `Active USB-C ports: ${actives.length} of ${tc.length}. Overcurrents recorded by the ports: ${oc}${oc ? ": try another cable or device." : ", all good."}`) : "";
  // schéma Alimentation : branche « Appareils branchés »
  const pw = devs.filter(d => d.bus === "USB" || d.bus === "Thunderbolt");
  if (flow.D) {
    const on = pw.length > 0 || devs.some(d => d.out), req = pw.reduce((t, d) => t + (d.ma_req || 0), 0);
    const wOut = devs.reduce((t, d) => t + (d.out ? d.out.w : 0), 0);
    flow.D.g.style.display = on ? "" : "none"; flow.links.MD.style.display = on ? "" : "none";
    $("#powerflow").setAttribute("viewBox", on ? "0 0 760 330" : "0 0 760 230"); $("#powerflow").style.aspectRatio = on ? "760 / 330" : "";
    flow.devs = on ? Math.max(wOut, 1) : 0;
    flow.D.w.txt = on ? (wOut ? fmtW(wOut) : req ? `≈ ${mAtoW(req)}` : T(`${pw.length} appareil${pw.length > 1 ? "s" : ""}`, `${pw.length} device${pw.length > 1 ? "s" : ""}`)) : "";
    flow.D.sub.txt = on ? devs.filter(d => d.out || d.bus !== "Bluetooth").slice(0, 2).map(d => d.name + (d.port != null ? ` · ${portLabel(d.port).toLowerCase()}` : "")).join(", ") : "";
    flow.links.MD.classList.toggle("on", on);
  }
  // schéma Stockage : disques externes
  if (synDisk && synDisk.n.ext) {
    const on = disks.length > 0, n = synDisk.n.ext;
    n.g.style.display = on ? "" : "none"; synDisk.links.ext.style.display = on ? "" : "none";
    $("#syn-disk").setAttribute("viewBox", on ? "0 0 1000 400" : "0 0 1000 310");
    if (on) {
      const free = disks.reduce((t, d) => t + d.volumes.reduce((u, v) => u + (v.free || 0), 0), 0);
      n.t.txt = disks.length > 1 ? T(`${disks.length} disques externes`, `${disks.length} external drives`) : disks[0].name;
      n.w.txt = fmtBytes(disks.reduce((t, d) => t + (d.size || 0), 0));
      n.sub.txt = T(`${fmtBytes(free)} libres`, `${fmtBytes(free)} free`);
      n.c.setCls("node on"); synDisk.links.ext.setCls("link cool");
    }
  }
  // schéma Réseau : Bluetooth
  if (net.btT) net.btT.txt = !bt ? "" : !bt.on ? T("Bluetooth désactivé", "Bluetooth off")
    : btOn.length ? T("Bluetooth : ", "Bluetooth: ") + btOn.map(d => d.name + (btBatt(d) ? ` (${btBatt(d)})` : "")).join(", ") : T("Bluetooth activé, aucun appareil connecté", "Bluetooth on, no device connected");
}

// ---------------------------------------------------------------- mémoire : trois façons de la dessiner (à essayer)
// A : synoptique (flux animés), B : réservoir (cuve par couches), C : instruments (cadrans à aiguille).
const VIZ_KEY = "auspex-memviz";
let memViz = ["A", "B", "C"].includes(localStorage.getItem(VIZ_KEY)) ? localStorage.getItem(VIZ_KEY) : "A";
const SVGNS = "http://www.w3.org/2000/svg";
const mk = (tag, attrs, parent) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
const vz = {};
function setViz(v, draw = true) {
  memViz = v; localStorage.setItem(VIZ_KEY, v);
  $$("#viz-seg button").forEach(b => b.classList.toggle("on", b.dataset.viz === v));
  $$(".viz").forEach(el => el.hidden = el.dataset.viz !== v);
  if (draw) renderViz();
}
// --- A : synoptique
// --- A : synoptique (même moteur que Stockage et Énergie : points limités à 20 images/s, rien quand rien ne circule)
(function buildA() {
  const svg = $("#viz-a-svg"); if (!svg) return;
  const s = synoptic(svg, "memory", {
    app: { x: 130, y: 150, r: 38, label: "Tes applis", ico: "M-14 -14h12v12h-12zM2 -14h12v12h-12zM-14 2h12v12h-12zM2 2h12v12h-12z" },
    ram: { x: 430, y: 150, r: 44, label: "RAM", ico: "M-20 -10h40v20h-40zM-12 -10v20M-4 -10v20M4 -10v20M12 -10v20M-20 15h4M16 15h4" },
    comp: { x: 760, y: 50, r: 38, side: "right", label: "Compressée", ico: "M-10 -12h20M-10 12h20M-6 -12v6l6 6-6 6v6M6 -12v6l-6 6 6 6v6" },
    cache: { x: 760, y: 150, r: 38, side: "right", label: "Cache de fichiers", ico: "M-12 -14h16l8 8v20h-24zM4 -14v8h8" },
    swap: { x: 760, y: 250, r: 38, side: "right", label: "Swap sur le SSD", ico: "M-14 -8h28v16h-28zM-8 8v4M8 8v4M-8 0h4" },
  }, { app: ["app", "ram"], comp: ["ram", "comp"], cache: ["ram", "cache"], swap: ["ram", "swap"] });
  const exp = { app: "app", ram: "used", comp: "compressed", cache: "cached", swap: "swap" };
  for (const k in exp) s.n[k].g.setAttribute("data-explain", exp[k]);
  vz.a = { syn: s, n: s.n, links: s.links };
})();
// --- B : réservoir
(function buildB() {
  const svg = $("#viz-b-svg"); if (!svg) return;
  mk("defs", {}, svg).innerHTML = `<clipPath id="vzb-clip"><rect x="70" y="20" width="150" height="280" rx="24"/></clipPath>`;
  mk("rect", { x: 70, y: 20, width: 150, height: 280, rx: 24, class: "tank-bg" }, svg);
  const g = mk("g", { "clip-path": "url(#vzb-clip)" }, svg);
  vz.b = { layers: {} };
  for (const k of ["wired", "app", "compressed", "other", "cached"]) vz.b.layers[k] = mk("rect", { x: 70, width: 150, y: 300, height: 0, class: "layer " + k, "data-explain": EXPLAIN_KEY[k] }, g);
  mk("rect", { x: 70, y: 20, width: 150, height: 280, rx: 24, class: "tank-edge" }, svg);
  // échelle de pression à droite (vert / orange / rouge)
  const sc = (f0, f1, cls) => mk("rect", { x: 240, width: 8, y: 300 - 280 * f1, height: 280 * (f1 - f0), rx: 3, class: "zone " + cls }, svg);
  sc(0, .6, "ok"); sc(.6, .85, "warn"); sc(.85, 1, "bad");
  vz.b.mark = mk("path", { class: "mark", d: "M0 0 l-12 -7 v14 z" }, svg);
  vz.b.markT = mk("text", { class: "s", x: 258, y: 0, style: "text-anchor:start" }, svg);
  const tl = mk("text", { class: "s", x: 244, y: 316 }, svg); tl.txt = "pression";
})();
// --- C : instruments
const DIALS = [["press", "Pression", "pressure"], ["swap", "Écriture sur le SSD", "swap"], ["comp", "Compression", "compressed"], ["free", "Récupérable", "app"]];
(function buildC() {
  const box = $("#viz-c-dials"); if (!box) return;
  vz.c = {};
  const R = 70, cx = 100, cy = 96, a0 = -210, a1 = 30;
  const pt = f => { const a = (a0 + (a1 - a0) * f) * Math.PI / 180; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; };
  const arc = (f0, f1) => { const [sx, sy] = pt(f0), [ex, ey] = pt(f1); return `M${sx} ${sy} A${R} ${R} 0 ${(f1 - f0) * 240 > 180 ? 1 : 0} 1 ${ex} ${ey}`; };
  vz.c.pt = pt;
  for (const [k, title, ex] of DIALS) {
    const d = document.createElement("button"); d.cn = "dial"; d.dataset.explain = ex;
    d.innerHTML = `<span>${title}</span>`;
    const svg = mk("svg", { viewBox: "0 0 200 150" }, d);
    if (k === "free") mk("path", { d: arc(0, 1), class: "z neutral" }, svg);
    else { mk("path", { d: arc(0, .6), class: "z ok" }, svg); mk("path", { d: arc(.6, .85), class: "z warn" }, svg); mk("path", { d: arc(.85, 1), class: "z bad" }, svg); }
    const needle = mk("line", { x1: cx, y1: cy, x2: cx, y2: cy, class: "needle" }, svg);
    mk("circle", { cx, cy, r: 6, class: "hub" }, svg);
    const val = mk("text", { x: 100, y: 140, class: "w" }, svg);
    const note = document.createElement("small"); d.appendChild(note);
    box.appendChild(d);
    vz.c[k] = { needle, val, note, f: 0 };
  }
})();
function setDial(k, frac, value, note) {
  const d = vz.c && vz.c[k]; if (!d) return;
  frac = Math.max(0, Math.min(1, frac || 0));
  d.f = REDUCED ? frac : d.f + (frac - d.f) * 0.35;   // l'aiguille glisse doucement vers sa valeur
  const [x, y] = vz.c.pt(d.f); d.needle.setAttribute("x2", x); d.needle.setAttribute("y2", y);
  d.val.txt = value; d.note.txt = note;
}
function renderViz() {
  const st = memState(); if (!st || !st.im) return;
  const part = k => (st.im.parts.find(x => x.key === k) || {}).bytes || 0;
  const total = st.total, swapRate = st.swapRate, cand = cleanCandidates(st), gain = cand.reduce((t, a) => t + a.rss, 0);
  const used = total - part("free");
  if (memViz === "A" && vz.a) {
    const n = vz.a.n, top = st.apps.slice(0, 3).map(a => a.name).join(", ");
    n.app.w.txt = fmtBytes(part("app")); n.app.sub.txt = top || "—";
    const gib = b => `${nf(b / GiB, 1)} ${U.G}`;
    n.ram.t.txt = `RAM · ${Math.round(total / GiB)} ${U.G}`; n.ram.w.txt = T(`${gib(used)} occupés`, `${gib(used)} in use`);
    n.ram.sub.txt = T(`dont ${fmtBytes(part("wired"))} réservés par macOS`, `incl. ${fmtBytes(part("wired"))} reserved by macOS`);
    n.comp.w.txt = fmtBytes(part("compressed")); n.comp.sub.txt = T(`loge ${fmtBytes(st.im.compressed_raw)} de données`, `holds ${fmtBytes(st.im.compressed_raw)} of data`);
    n.cache.w.txt = fmtBytes(part("cached")); n.cache.sub.txt = T("se libère tout seul", "frees itself");
    n.swap.w.txt = fmtBytes(st.m.swap_used || 0);
    n.swap.sub.txt = swapRate == null ? T("mesure en cours…", "measuring…") : swapRate < MB ? T("écrit en ce moment : rien", "writing now: nothing") : T(`écrit ${fmtBytes(swapRate)}/min`, `writing ${fmtBytes(swapRate)}/min`);
    const on = { app: part("app") > 0, comp: st.compRatio > 0.02, cache: part("cached") > 0, swap: swapRate != null && swapRate >= MB };
    const rate = { app: 1.5, comp: 1 + 4 * st.compRatio, cache: 1, swap: swapRate ? ioRate(swapRate / 60) : 0 };
    for (const k in on) { vz.a.links[k].setCls("link" + (on[k] ? (k === "cache" ? " cool" : " on") : "")); synStream(vz.a.syn, k, k, on[k] ? rate[k] : 0, false, k === "cache"); }
    n.app.c.setCls("node on"); n.ram.c.setCls("node " + (st.level === "ok" ? "on" : st.level));
    n.comp.c.setCls("node " + (st.compRatio > 0.25 ? "warn" : "")); n.cache.c.setCls("node on");
    n.swap.c.setCls("node " + (swapRate > 100 * MB ? "bad" : swapRate > 10 * MB ? "warn" : ""));
    $("#viz-a-head").txt = T(`Pression ${nf(st.m.pressure_pct)} %`, `Pressure ${nf(st.m.pressure_pct)}%`);
  }
  if (memViz === "B" && vz.b) {
    let y = 300;
    for (const k of ["wired", "app", "compressed", "other", "cached"]) {
      const h = 280 * part(k) / total; y -= h;
      vz.b.layers[k].setAttribute("y", y); vz.b.layers[k].setAttribute("height", Math.max(0, h));
    }
    const f = (st.m.pressure_pct || 0) / 100, my = 300 - 280 * f;
    vz.b.mark.setAttribute("transform", `translate(238 ${my})`);
    vz.b.markT.setAttribute("y", my + 4); vz.b.markT.txt = nf(st.m.pressure_pct) + " %";
    $("#viz-b-legend").htmlIf = [["cached", T("Cache de fichiers", "File cache"), T("s'écoule tout seul", "drains on its own")],
      ["compressed", T("Compressée", "Compressed"), T(`${fmtBytes(st.im.compressed_raw)} de données tassées`, `${fmtBytes(st.im.compressed_raw)} of data squeezed`)],
      ["app", T("Tes applis", "Your apps"), T("se vide en fermant des applis", "empties when you quit apps")],
      ["wired", T("Réservée par macOS", "Reserved by macOS"), T("fond de cuve, fixe", "fixed, at the bottom")]]
      .map(([k, l, s]) => `<button class="kpi-b ${k}" data-explain="${EXPLAIN_KEY[k]}"><span>${l}</span><b>${fmtBytes(part(k))}</b><small>${s}</small></button>`).join("");
  }
  if (memViz === "C" && vz.c) {
    const p = st.m.pressure_pct || 0;
    setDial("press", p / 100, nf(p) + " %", [T("zone verte : tout va bien", "green zone: all good"), T("zone orange : à surveiller", "orange zone: keep an eye on it"), T("zone rouge : ferme une appli", "red zone: quit an app")][st.m.pressure_level ?? 0]);
    const r = swapRate || 0, rf = r < 10 * MB ? .6 * r / (10 * MB) : r < 100 * MB ? .6 + .25 * (r - 10 * MB) / (90 * MB) : .85 + .15 * Math.min(1, (r - 100 * MB) / (400 * MB));
    setDial("swap", rf, swapRate == null ? "…" : r < MB ? "0" : fmtBytes(r), swapRate == null ? T("mesure en cours", "measuring") : r < MB ? T("aucune : le SSD est épargné", "none: the SSD is spared") : T("par minute", "per minute"));
    const cr = st.compRatio;
    setDial("comp", cr < .25 ? .6 * cr / .25 : cr < .35 ? .6 + .25 * (cr - .25) / .1 : .85 + .15 * Math.min(1, (cr - .35) / .15), nf(cr * 100) + " %",
      cr < .25 ? T("un peu, c'est normal", "a little, that's normal") : T("beaucoup : le Mac est à l'étroit", "a lot: the Mac is cramped"));
    setDial("free", total ? gain / total : 0, fmtBytes(gain), cand.length ? T(`${cand.length} appli${cand.length > 1 ? "s" : ""} à fermer`, `${cand.length} app${cand.length > 1 ? "s" : ""} to quit`) : T("rien ne dort en arrière-plan", "nothing idle in background"));
  }
}
$$("#viz-seg button").forEach(b => b.addEventListener("click", () => setViz(b.dataset.viz)));
setViz(memViz, false);   // « last » n'existe pas encore au chargement

// ---------------------------------------------------------------- navigation
const TITLES = { overview: "Vue d'ensemble", memory: "Mémoire et applis", storage: "Stockage", network: "Réseau", energy: "Énergie et capteurs", power: "Alimentation et ports", history: "Historique", diag: "Diagnostic", checkup: "Bilan de santé", tools: "Outils de maintenance", settings: "Réglages" };
let view = "overview";
function show(v) {
  if (!TITLES[v]) v = "overview";
  view = v; dirty = true;
  $$(".view").forEach(s => s.classList.toggle("on", s.id === "v-" + v));
  $$(".nav").forEach(a => a.classList.toggle("on", a.dataset.view === v));
  $("#view-title").txt = TITLES[v];
  $("#selbar").hidden = !(v === "storage" && sel.size);
  if (typeof kick === "function") kick();
  if (v === "memory") { loadApps(); loadVm(); loadAppMem(); loadWaste(); }
  if (v === "network") { loadNetApps(); loadConn(); }
  if (v === "tools") { loadStartup(); loadUnApps(); loadUpdates(); loadLeftovers(); }
  if (v === "history") loadHistory();
  if (v === "diag") loadDiag();
  if (v === "checkup") { loadCheckup(); loadProtection(); }
  if (v === "storage") { loadDupes(); loadICloud(); loadCare(); }
  if (v === "settings") { loadSettings(); loadCost(); }
  if (v === "overview" && last) Auspex.update(last);
}
addEventListener("hashchange", () => show(location.hash.slice(1)));
$$("[data-go]").forEach(b => b.addEventListener("click", () => { location.hash = b.dataset.go; }));
$$("[data-settings]").forEach(b => b.addEventListener("click", () => post("/api/open-settings", { pane: b.dataset.settings })));

// ---------------------------------------------------------------- modale
function modal(title, html, buttons) {
  return new Promise(resolve => {
    $("#modal-title").txt = title; $("#modal-body").innerHTML = html;
    const box = $("#modal-btns"); box.innerHTML = "";
    const close = v => { $("#modal").hidden = true; document.removeEventListener("keydown", onKey); resolve(v); };
    const onKey = e => { if (e.key === "Escape") close(null); };
    for (const b of buttons) {
      const el = document.createElement("button"); el.cn = b.cls || "ghost"; el.txt = b.label;
      el.addEventListener("click", () => { if (b.check && !b.check()) return; close(b.value); });
      box.appendChild(el); if (b.disabledUntil) b.disabledUntil(el);
    }
    document.addEventListener("keydown", onKey);
    $("#modal").hidden = false;
    ($("#modal-body input") || box.lastChild).focus();
  });
}
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") $("#modal-btns .ghost")?.click(); });

// ---------------------------------------------------------------- flux temps réel
let last = null;
function onSnap(s) {
  last = s; dirty = true; if (typeof kick === "function") kick();
  const g = s.gpu, m = s.mem, d = s.disk, n = s.net, p = s.power, gw = n.gw || {}, inet = n.inet || {};
  push("cpu", s.cpu.usage != null ? s.cpu.usage * 100 : null);
  push("gpu", g.usage != null ? g.usage * 100 : null);
  push("tcpu", s.temp.cpu); push("tgpu", s.temp.gpu);
  push("press", m.pressure_pct); push("swapp", m.swap_total ? 100 * m.swap_used / m.swap_total : null);
  push("gw", gw.ms); push("inet", inet.ms); push("nin", n.in_bps); push("nout", n.out_bps);
  push("psys", p.sys); push("pchip", p.chip); push("pin", p.plugged ? p.dc_in : 0);
}
function render() {
  const s = last; if (!s) return;
  const g = s.gpu, m = s.mem, d = s.disk, n = s.net, p = s.power, gw = n.gw || {}, inet = n.inet || {};
  if (s.soc.chip) $("#model").txt = `${s.soc.chip} · ${s.soc.mem_gb} Go`;
  $("#uptime").txt = fmtUptime(s.uptime);
  if (view === "overview") Auspex.update(s);
  // mémoire
  setK("mem_used", m.used / GiB, 1); setK("mem_total", m.total / GiB, 0);
  setK("pressure", m.pressure_pct); setK("swap", m.swap_used / GiB, 1); setK("swap_total", m.swap_total / GiB, 1);
  setK("gpu_mem", g.mem_used / GiB, 2); setK("gpu_alloc", g.mem_alloc / GiB, 1);
  const memPct = m.total ? 100 * m.used / m.total : 0;
  $("#mem-bar").style.width = memPct + "%";
  const swapPct = m.swap_total ? 100 * m.swap_used / m.swap_total : 0;
  $("#swap-bar").style.width = swapPct + "%";
  const pc = m.pressure_level === 2 ? C.red : m.pressure_level === 1 ? C.amber : C.teal;
  pressureRing((m.pressure_pct || 0) / 100, pc, m.pressure_pct == null ? "—" : nf(m.pressure_pct) + " %",
    ["Pression normale", "Pression élevée", "Pression critique"][m.pressure_level ?? 0] || "");
  // disque
  if (d.total) {
    setK("disk_free", d.free / 1e9, 1); setK("disk_total", d.total / 1e9, 0);
    const used = d.used / d.total, th = s.th.disk_used_pct;
    diskRing(used, used * 100 >= th[1] ? C.red : used * 100 >= th[0] ? C.amber : C.cobalt, nf(used * 100) + " %", "occupé");
  }
  setText("disk_r", fmtRate(d.read_bps)); setText("disk_w", fmtRate(d.write_bps));
  const sm = d.smart;
  $("#smart-short").txt = sm ? (sm.passed === false ? T("Problème signalé", "Problem reported") : T(`Bonne (usure ${nf(sm.wear_pct)} %)`, `Good (wear ${nf(sm.wear_pct)} %)`)) : T("Pas encore lue", "Not read yet");
  if (view === "storage") renderSsdHealth(sm, s.status && s.status.smart);
  // réseau
  setK("inet_ms", inet.ms, 0); setK("gw_ms", gw.ms, 1); setK("gw_loss", gw.loss_pct, 0); setK("inet_loss", inet.loss_pct, 0); setK("inet_jit", inet.jitter_ms, 1);
  setText("net_in", fmtRate(n.in_bps)); setText("net_out", fmtRate(n.out_bps));
  net.gwOk = gw.ms != null; net.inetOk = inet.ms != null; net.inBps = n.in_bps || 0; net.outBps = n.out_bps || 0;
  net.n[0].c.setCls("node ok"); net.n[0].sub.txt = n.iface ? `interface ${n.iface}` : "";
  net.n[1].c.setCls("node " + (n.gateway ? (net.gwOk ? "ok" : "bad") : "bad")); net.n[1].sub.txt = n.gateway || "aucune";
  net.n[2].c.setCls("node " + (net.inetOk ? "ok" : "bad")); net.n[2].sub.txt = n.inet_target || "";
  net.l1.setCls("link " + (net.gwOk ? "ok" : "bad")); net.l2.setCls("link " + (net.inetOk ? "ok" : "bad"));
  net.ms1.txt = net.gwOk ? nf(gw.ms, 1) + " ms" : "pas de réponse"; net.ms1.setCls("ms" + (net.gwOk ? "" : " bad"));
  net.ms2.txt = net.inetOk ? nf(inet.ms) + " ms" : "pas de réponse"; net.ms2.setCls("ms" + (net.inetOk ? "" : " bad"));
  const wf = (s.inv || {}).wifi, QEN = { excellente: "excellent", bonne: "good", moyenne: "fair", faible: "weak" };
  net.wifiT.txt = wf && wf.connected ? T(`Wi-Fi ${nf(wf.band_ghz, 1)} GHz · réception ${wf.quality}`, `Wi-Fi ${nf(wf.band_ghz, 1)} GHz · ${QEN[wf.quality] || wf.quality} signal`) : "";
  const diag = $("#net-diag");
  if (!n.gateway) { diag.txt = "Le Mac n'est connecté à aucun réseau : vérifie le Wi-Fi ou le câble."; diag.cn = "diag bad"; }
  else if (!net.inetOk && net.gwOk) { diag.txt = "La box répond mais pas Internet : le souci vient de la box ou du fournisseur, pas du Mac."; diag.cn = "diag bad"; }
  else if (!net.inetOk) { diag.txt = "Ni la box ni Internet ne répondent : Wi-Fi, câble ou box."; diag.cn = "diag bad"; }
  else if (!net.gwOk) { diag.txt = "Internet répond. La box ne répond pas au ping, ce qui est courant (filtrage) et sans gravité."; diag.cn = "diag"; }
  else { diag.txt = "Tout répond : le Mac, la box et Internet."; diag.cn = "diag"; }
  // énergie
  setK("sys_w", p.sys, 1); setK("dc_in", p.dc_in, 1);
  const pw = [["CPU", p.cpu, "cobalt"], ["GPU", p.gpu, "gpu"], ["RAM", p.ram, "teal"], ["Neural Engine", p.ane, "amber"], ["Puce (total)", p.chip, "cobalt"]];
  const maxW = Math.max(5, ...pw.map(x => x[1] || 0));
  $("#power-bars").htmlIf = pw.map(([l, v, c]) => `<div class="pb"><span>${l}</span><div class="bar"><i style="width:${100 * (v || 0) / maxW}%;background:${C[c]}"></i></div><b>${v == null ? "—" : nf(v, 2) + " W"}</b></div>`).join("");
  $("#power-note").txt = (p.chip != null && p.chip < 0.5) ? "Au repos, une puce M2 consomme moins d'un demi-watt : c'est normal. Lance une vidéo ou un jeu et les barres montent." : "";
  const bp = p.battery_pct;
  $("#batt-pct").txt = bp == null ? "—" : bp + " %";
  const bf = $("#batt-fill"); bf.style.width = (bp || 0) + "%"; bf.classList.toggle("charging", !!p.charging);
  bf.style.backgroundColor = bp == null ? C.ink3 : bp <= 10 ? C.red : bp <= 20 ? C.amber : C.teal;
  $("#batt-state").txt = p.charging ? "En charge." : p.plugged ? "Branché, charge en pause (macOS gère la charge optimisée)." : "Sur batterie.";
  if (view === "energy") { renderFans(s.fans); renderSmart(sm, s.status.smart); renderSynChip(s); }
  renderPower(s); renderInv(s);
  if (view === "storage") renderSynDisk(s);
  if (view === "storage") { const pg = s.disk && s.disk.purgeable;
    $("#disk-purge").txt = pg == null ? "—" : T(`${fmtBytes(pg)} (caches iCloud, instantanés…)`, `${fmtBytes(pg)} (iCloud caches, snapshots…)`); }
  if (view === "energy") renderCores(s);
  if (["power", "storage", "network"].includes(view)) renderPlugged(s); if (view === "memory") { renderVerdict(); renderViz(); }
  // alertes
  const al = $("#alerts"), sig = JSON.stringify(s.alerts.map(a => a.msg));
  if (al.dataset.sig !== sig) { al.dataset.sig = sig;
    al.innerHTML = s.alerts.length ? s.alerts.map(a => `<span class="alert ${a.level}">${esc(a.msg)}</span>`).join("") : `<span class="alert ok">Tout est normal</span>`; }
}
function renderFans(fans) {
  const box = $("#fans");
  if (!fans.length) { box.innerHTML = `<p class="empty">Aucun ventilateur détecté.</p>`; return; }
  if (box.children.length !== fans.length || !box.querySelector(".rotor")) {
    box.innerHTML = fans.map((f, i) => `<div class="fan"><svg viewBox="0 0 100 100"><circle class="ring" cx="50" cy="50" r="46"/><g class="rotor">
      ${[0, 72, 144, 216, 288].map(a => `<path class="blade" transform="rotate(${a} 50 50)" d="M50 50 C 46 30, 58 14, 70 12 C 66 26, 60 40, 50 50z"/>`).join("")}
      <circle cx="50" cy="50" r="7" fill="var(--ink-2)"/></g></svg><div><b data-fan="${i}">—</b><small data-fanm="${i}"></small></div></div>`).join("");
  }
  fans.forEach((f, i) => {
    const rot = box.querySelectorAll(".rotor")[i], frac = f.max_rpm ? f.rpm / f.max_rpm : 0;
    $(`[data-fan="${i}"]`, box).txt = nf(f.rpm) + " tr/min";
    $(`[data-fanm="${i}"]`, box).txt = f.rpm ? `${nf(frac * 100)} % du maximum (${nf(f.max_rpm)} tr/min)` : "À l'arrêt : le Mac est assez frais pour s'en passer.";
    rot.style.animationPlayState = f.rpm > 0 ? "running" : "paused";
    rot.style.animationDuration = (1.4 - Math.min(1, frac) * 1.2).toFixed(2) + "s";
  });
}
// page Stockage : santé du SSD lue directement dans le contrôleur NVMe (SMART)
let ssdhKey = "";
function renderSsdHealth(sm, status) {
  const key = JSON.stringify(sm) + LANG;
  if (key === ssdhKey) return; ssdhKey = key;
  if (!sm) { $("#ssdh").htmlIf = `<p class="hint">${esc(status || "")}</p>`; $("#ssdh-head").txt = ""; return; }
  const life = Math.max(0, 100 - (sm.wear_pct || 0));
  const ok = sm.passed !== false;
  $("#ssdh-head").txt = [sm.model, sm.firmware ? T(`micrologiciel ${sm.firmware}`, `firmware ${sm.firmware}`) : null].filter(Boolean).join(" · ");
  const box = (k, v, sub) => `<div><span>${k}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
  $("#ssdh").htmlIf = `
    <div class="ssdh-life ${ok ? "" : "bad"}">
      <div><b>${nf(life)} %</b><span>${T("de durée de vie restante", "of life left")}</span></div>
      <div class="bar"><i style="width:${life}%"></i></div>
      <small>${ok ? T(`Verdict du SSD : <b>bon</b>. Usure ${nf(sm.wear_pct)} % : à 100 %, il a atteint l'endurance prévue par le fabricant (il peut continuer, mais c'est le moment de surveiller).`,
                     `SSD verdict: <b>good</b>. Wear ${nf(sm.wear_pct)} %: at 100 % it has reached the maker's rated endurance (it can keep going, but watch it).`)
                  : T("Le SSD signale un problème : sauvegarde tes fichiers dès maintenant.", "The SSD reports a problem: back up your files now.")}</small>
    </div>
    <div class="kpis3">
      ${box(T("Écrit depuis sa fabrication", "Written since new"), `${nf(sm.written_tb, 1)} To`, T("c'est ce qui use un SSD", "this is what wears an SSD"))}
      ${box(T("Lu depuis sa fabrication", "Read since new"), `${nf(sm.read_tb, 1)} To`, T("lire n'use pas", "reading causes no wear"))}
      ${box(T("Température", "Temperature"), `${nf(sm.temp)} °C`, T("normal sous 70 °C", "normal below 70 °C"))}
      ${box(T("Heures comptées par le SSD", "Hours counted by the SSD"), nf(sm.power_on_hours), T("chiffre bas sur tous les Mac Apple Silicon (gestion d'énergie propre à Apple) : pas l'âge réel du Mac", "low on every Apple Silicon Mac (Apple's own power management): not the Mac's real age"))}
      ${sm.power_cycles != null ? box(T("Allumages", "Power cycles"), nf(sm.power_cycles), "") : ""}
      ${box(T("Arrêts brutaux", "Unsafe shutdowns"), nf(sm.unsafe_shutdowns), T("batterie à plat ou plantage, sans extinction propre", "flat battery or crash, no clean shutdown"))}
      ${box(T("Réserve de secours", "Spare blocks"), `${nf(sm.spare_pct)} %`, sm.spare_threshold != null ? T(`alerte sous ${sm.spare_threshold} %`, `alert below ${sm.spare_threshold} %`) : "")}
      ${box(T("Erreurs de données", "Media errors"), nf(sm.media_errors), sm.media_errors ? T("à surveiller", "keep an eye on it") : T("aucune, parfait", "none, perfect"))}
      ${sm.error_log_entries != null ? box(T("Incidents journalisés", "Logged incidents"), nf(sm.error_log_entries), "") : ""}
    </div>
    <p class="hint">${T("Lu toutes les minutes dans le contrôleur du SSD, sans mot de passe.", "Read every minute from the SSD controller, no password needed.")}</p>`;
}
function renderSmart(sm, status) {
  const el = $("#smart");
  if (!sm) { el.htmlIf = `<p class="hint">${esc(status)}.</p>`; return; }
  const kv = (k, v) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`;
  el.htmlIf = kv("Modèle", esc(sm.model)) + kv("Verdict SMART", sm.passed ? "OK" : "Échec") + kv("Usure", nf(sm.wear_pct) + " %") +
    kv("Température", nf(sm.temp) + " °C") + kv("Données écrites", nf(sm.written_tb, 1) + " To") + kv("Heures d'allumage", nf(sm.power_on_hours)) +
    kv("Erreurs média", nf(sm.media_errors));
}

let es, lostServer = false;
// Témoin « en direct » : distingue serveur arrêté, capteurs en relance et flux figé.
let lastMsg = Date.now();
function liveState() {
  if (lostServer || !last) return;
  const mm = last.status && last.status.macmon;
  let cls = "live ok", txt = "en direct";
  if (Date.now() - lastMsg > 8000) { cls = "live bad"; txt = "plus de mesures"; }
  else if (mm && mm !== "ok") { cls = "live warn"; txt = "capteurs en relance"; }
  $("#live").cn = cls; $("#live span").txt = txt;
}
setInterval(liveState, 3000);
function connect() {
  es = new EventSource("/stream?t=" + encodeURIComponent(TOKEN));
  es.onopen = async () => {
    if (lostServer) {   // le serveur a redémarré : nouveau jeton, on recharge la page
      try { const r = await fetch("/api/ping"); if (r.ok) return location.reload(); } catch (e) { /* réessaie au prochain essai */ }
      return;
    }
    lostServer = false; lastMsg = Date.now();
    $("#live").cn = "live ok"; $("#live span").txt = "en direct"; };
  es.onmessage = e => { lastMsg = Date.now(); onSnap(JSON.parse(e.data)); if (!document.hidden) render(); liveState(); };   // fenêtre cachée : on garde les mesures, sans redessiner
  es.onerror = () => { lostServer = true; $("#live").cn = "live bad"; $("#live span").txt = "serveur arrêté"; };
}
fetch("/api/history").then(r => {
  if (r.status === 403) { noAccess(); throw new Error("403"); }
  return r.json();
}).then(list => { list.forEach(onSnap); render(); connect(); }).catch(e => { if (e.message !== "403") connect(); });
function noAccess() {
  $("#live").cn = "live bad"; $("#live span").txt = "accès refusé";
  toast("Cette page n'a pas la clé d'accès d'Auspex. Ouvre Auspex depuis son icône, ou relance start.command.", "err", 600000);
}

// boucle d'animation : graphiques qui défilent, cadrans, nombres, paquets réseau
// La boucle ne tourne que lorsqu'il y a quelque chose à animer, et au plus 30 fois par seconde.
// Mise à jour d'Auspex : la page se recharge d'elle-même (plus besoin de ⌘R).
let assetsSeen = null;
async function checkAssets() {
  try {
    const r = await (await fetch("/api/ping", { cache: "no-store" })).json();
    if (assetsSeen && r.assets && r.assets !== assetsSeen) location.reload();
    assetsSeen = r.assets || assetsSeen;
  } catch (e) { /* serveur arrêté : géré par le flux en direct */ }
}
checkAssets(); setInterval(checkAssets, 15000);

var prevT = performance.now(), dirty = true, rafOn = false;
function kick() { if (!rafOn) { rafOn = true; prevT = performance.now(); requestAnimationFrame(frame); } }
function animating() {
  return tweens.size > 0 || Auspex.busy() ||
    (view === "network" && (net.pk.length > 0 || (net.gwOk && net.inetOk))) ||
    (view === "power" && (flow.dots.length > 0 || flow.pin > 0.3 || flow.sys > 0.3)) || synBusy();
}
function frame(t) {
  if (t - prevT < 48) { requestAnimationFrame(frame); return; }   // ~20 images/s suffisent et ménagent la batterie
  const dt = Math.min(0.1, (t - prevT) / 1000); prevT = t;
  // graphiques : redessinés seulement quand une mesure arrive (1 fois/s), pour ne pas charger le GPU qu'on mesure
  if (dirty) { dirty = false; for (const c of charts) if (c.c.offsetParent) c.draw(0); }
  Auspex.frame();
  for (const [el, tw] of tweens) { el.txt = tw.fmt ? tw.fmt(tw.val()) : nf(tw.val(), tw.dec); if (performance.now() - tw.t0 > 380) tweens.delete(el), el.txt = tw.fmt ? tw.fmt(tw.to) : nf(tw.to, tw.dec); }
  if (view === "network") netFrame(dt);
  if (view === "power") flowFrame(dt);
  for (const sy of syns) if (sy.view === view) synFrame(sy, dt);
  if (!REDUCED && !document.hidden && (dirty || animating())) requestAnimationFrame(frame); else rafOn = false;
}
kick();
document.addEventListener("visibilitychange", () => { if (!document.hidden) { render(); dirty = true; kick(); } });

// ---------------------------------------------------------------- applis ouvertes
const pendingQuit = new Map();
let appsTimer = null;
async function loadApps() {
  clearTimeout(appsTimer);
  try {
    const r = await (await fetch("/api/apps")).json();
    renderApps(r);
    if (amData) renderWrites();
  } catch (e) { $("#apps").innerHTML = `<p class="empty">Liste indisponible.</p>`; }
  if (view === "memory") appsTimer = setTimeout(loadApps, 3000);
}
function renderApps(r) {
  lastApps = r;
  const total = last && last.mem.total || 8 * GiB, max = Math.max(...r.apps.map(a => a.rss), 1);
  const alive = new Set(r.apps.map(a => a.pid));
  for (const pid of pendingQuit.keys()) if (!alive.has(pid)) pendingQuit.delete(pid);
  $("#apps").innerHTML = r.apps.length ? r.apps.map(a => {
    const stuck = pendingQuit.has(a.pid) && Date.now() - pendingQuit.get(a.pid) > 5000;
    const btn = !a.quittable ? `<span class="hint">protégée</span>` : stuck
      ? `<button class="danger small" data-force="${a.pid}">Forcer</button>`
      : `<button class="ghost small" data-quit="${a.pid}" ${pendingQuit.has(a.pid) ? "disabled" : ""}>${pendingQuit.has(a.pid) ? "Fermeture…" : "Quitter"}</button>`;
    const tag = a.active ? `<span class="tag front">${T("au premier plan", "in front")}</span>`
      : a.cpu < 1 && a.rss >= 250 * 1024 ** 2 ? `<span class="tag idle">${T("endormie", "idle")}</span>` : "";
    return `<div class="app"><div class="nm">${esc(a.name)}${tag}<small>${T(`${nf(100 * a.rss / total)} % de la RAM · ${a.nproc} processus`, `${nf(100 * a.rss / total)}% of RAM · ${a.nproc} process${a.nproc > 1 ? "es" : ""}`)}${a.web_rss > 50 * 1024 ** 2 ? T(` · dont ${fmtBytes(a.web_rss)} de pages web`, ` · ${fmtBytes(a.web_rss)} of it web pages`) : ""}</small></div>
      <div class="mbar"><i style="width:${100 * a.rss / max}%"></i></div>
      <div class="num"><b>${fmtBytes(a.rss)}</b></div><div class="num cpu">${nf(a.cpu)} % CPU</div>${btn}</div>`;
  }).join("") : `<p class="empty">Aucune appli ouverte.</p>`;
  idleApps = r.apps.filter(a => a.quittable && !a.active && a.cpu < 1 && a.rss >= 250 * 1024 ** 2);
  const ib = $("#apps-idle");
  ib.hidden = !idleApps.length;
  ib.txt = T(`Fermer les applis endormies (${idleApps.length}, ${fmtBytes(idleApps.reduce((t, a) => t + a.rss, 0))})…`,
    `Quit idle apps (${idleApps.length}, ${fmtBytes(idleApps.reduce((t, a) => t + a.rss, 0))})…`);
  $("#procs").innerHTML = r.procs.map(p => `<div class="proc"><span title="${esc(p.name)}">${esc(p.name)}</span><b>${fmtBytes(p.rss)}</b></div>`).join("");
  $$("[data-quit]").forEach(b => b.addEventListener("click", () => quitApp(r.apps.find(a => a.pid === +b.dataset.quit), false)));
  $$("[data-force]").forEach(b => b.addEventListener("click", () => quitApp(r.apps.find(a => a.pid === +b.dataset.force), true)));
}
async function quitApp(a, force) {
  if (!a) return;
  const ok = await modal(force ? `Forcer ${a.name} à quitter ?` : `Quitter ${a.name} ?`,
    force ? `<p>${esc(a.name)} ne s'est pas fermée. Forcer la fermeture <b>perd tout travail non enregistré</b> dans cette appli.</p>`
          : `<p>Libère environ <b>${fmtBytes(a.rss)}</b> de mémoire (valeur approximative : une partie est partagée avec macOS).</p><p>L'appli peut te demander d'enregistrer avant de se fermer.</p>`,
    [{ label: "Annuler", value: false }, { label: force ? "Forcer à quitter" : "Quitter", value: true, cls: force ? "danger" : "primary" }]);
  if (!ok) return;
  const before = last ? last.mem.used : null;
  const r = await post("/api/quit-app", { pid: a.pid, force });
  toast(esc(r.msg), r.ok ? "ok" : "err");
  if (r.ok) {
    pendingQuit.set(a.pid, Date.now());
    setTimeout(() => { if (last && before != null) { const freed = before - last.mem.used;
      if (freed > 50 * 1024 ** 2) toast(`Mémoire libérée : <span class="freed">${fmtBytes(freed)}</span>`, "ok"); } }, 4000);
  }
  loadApps();
}
$("#apps-refresh").addEventListener("click", () => { loadApps(); loadVm(); });
let idleApps = [];
$("#apps-idle").addEventListener("click", () => memClean());

// ---------------------------------------------------------------- purge (cache disque)
async function loadVm() {
  try { const v = await (await fetch("/api/vm")).json(); $("#purge-cache").txt = fmtBytes(v.cache); return v; }
  catch (e) { return null; }
}
$("#purge-btn").addEventListener("click", async () => {
  const v = await loadVm();
  const ok = await modal("Vider le cache disque ?",
    `<p>macOS garde en ce moment <b>${v ? fmtBytes(v.cache) : "?"}</b> de fichiers en cache dans la mémoire. La purge rend cette place disponible tout de suite.</p>
     <p>Aucune appli n'est fermée et rien n'est supprimé sur le disque. Le cache se reremplit ensuite tout seul.</p>
     <p>macOS va te demander ton mot de passe dans sa propre fenêtre : Auspex ne le voit pas.</p>`,
    [{ label: "Annuler", value: false }, { label: "Purger", value: true, cls: "primary" }]);
  if (!ok) return;
  const b = $("#purge-btn"), out = $("#purge-result"); b.disabled = true; b.txt = "En attente du mot de passe…";
  try {
    const r = await post("/api/purge", { confirm: "PURGE" });
    if (r.ok) {
      const msg = `Mémoire libre : ${fmtBytes(r.before.free)} → <b>${fmtBytes(r.after.free)}</b> (<span class="freed">+${fmtBytes(Math.max(0, r.freed))}</span>). Cache de fichiers : ${fmtBytes(r.before.cache)} → ${fmtBytes(r.after.cache)}.`;
      out.innerHTML = msg + " Regarde la pression mémoire : c'est elle qui compte, et elle bouge peu."; out.hidden = false;
      toast(msg, "ok", 10000);
    } else toast(esc(r.msg), "err");
  } catch (e) { /* toast déjà affiché */ }
  b.disabled = false; b.txt = "Purger…"; loadVm();
});

// ---------------------------------------------------------------- stockage
const ICONS = {
  layers: "M12 3 3 8l9 5 9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5", doc: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7",
  box: "M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5 12 12l9-4.5M12 12v9", code: "m8 8-5 4 5 4M16 8l5 4-5 4M14 4l-4 16",
  file: "M6 3h9l4 4v14H6zM14 3v5h5", folder: "M3 6h6l2 2h10v11H3z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2", image: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15 9h.01",
};
const sel = new Map();   // id -> item
let scanData = null;
async function startScan() {
  const btn = $("#scan-btn"); btn.disabled = true; btn.txt = "Analyse en cours…";
  $("#scan-prog").hidden = false;
  await post("/api/scan");
  const poll = async () => {
    const st = await (await fetch("/api/scan")).json();
    $("#scan-bar").style.width = st.progress * 100 + "%"; $("#scan-step").txt = st.step;
    if (st.running) return setTimeout(poll, 400);
    btn.disabled = false; btn.txt = "Relancer l'analyse";
    setTimeout(() => { $("#scan-prog").hidden = true; }, 800);
    if (st.result) { scanData = st.result; sel.clear(); renderCats(); }
  };
  poll();
}
$("#scan-btn").addEventListener("click", startScan);
function renderCats() {
  const box = $("#cats");
  const open = new Set($$(".cat.open", box).map(c => c.dataset.cat));
  for (const c of scanData.categories) c.total_all = c.items.reduce((a, i) => a + i.size, 0);
  const maxItem = Math.max(1, ...scanData.categories.flatMap(c => c.items.map(i => i.size)));
  box.innerHTML = scanData.categories.map(c => `
    <div class="cat${open.has(c.key) ? " open" : ""}" data-cat="${c.key}">
      <button class="cat-head" aria-expanded="${open.has(c.key)}">
        <span class="cat-ico"><svg viewBox="0 0 24 24"><path d="${ICONS[c.icon] || ICONS.file}"/></svg></span>
        <span class="cat-title"><b>${esc(c.title)}</b><span>${esc(c.desc)}</span></span>
        <span class="cat-size">${c.items.length ? fmtBytes(c.total_all) : "rien"}</span>
        <svg class="chev" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>
      </button>
      <div class="cat-body">
        ${c.items.some(i => i.trashable) ? `<div class="cat-tools"><button class="ghost small" data-all="${c.key}">Tout sélectionner</button></div>` : ""}
        ${c.items.length ? c.items.map(i => `
          <label class="item" data-id="${i.id}">
            ${i.trashable ? `<input type="checkbox" data-sel="${i.id}">` : `<span></span>`}
            <span class="nm"><b>${esc(i.name)}</b><small>${esc(i.path)}${i.note ? ` · <span class="note">${esc(i.note)}</span>` : ""}</small></span>
            <span class="mbar"><i style="width:${Math.max(1, 100 * i.size / maxItem)}%"></i></span>
            <span class="sz">${fmtBytes(i.size)}</span>
            <span class="act"><button class="linkbtn" data-reveal="${i.id}">Afficher</button></span>
          </label>`).join("") : `<p class="empty">Rien à signaler ici.</p>`}
      </div>
    </div>`).join("");
  const fm = (scanData.map || []).filter(x => x.size >= 1024 ** 2);
  const dataVol = last && last.inv && last.inv.volumes && last.inv.volumes.volumes.find(x => x.role === "Data");
  const rest = dataVol ? dataVol.used - fm.reduce((t, x) => t + x.size, 0) : 0;
  if (rest > 1e9) fm.push({ label: T("Le reste (dossiers protégés, système, autres comptes)", "The rest (protected folders, system, other accounts)"),
    path: T("non détaillé sans autorisation", "not itemised without permission"), size: rest });
  $("#fmap-panel").hidden = !fm.length;
  const fmax = Math.max(1, ...fm.map(x => x.size));
  $("#fmap").innerHTML = fm.map(x => `<div class="fmap-row${/^(~\/|\/Applications)/.test(x.path) ? " fm-dir" : ""}" ${/^(~\/|\/Applications)/.test(x.path) ? `data-fpath="${esc(x.path)}"` : ""}><span>${esc(x.label)}<small>${esc(x.path)}</small></span>
    <div class="bar"><i style="width:${100 * x.size / fmax}%"></i></div><b>${fmtBytes(x.size)}</b></div>`).join("");
  $$(".cat-head", box).forEach(h => h.addEventListener("click", () => {
    const c = h.parentElement; c.classList.toggle("open"); h.setAttribute("aria-expanded", c.classList.contains("open")); }));
  $$("[data-sel]", box).forEach(cb => cb.addEventListener("change", () => {
    const it = findItem(cb.dataset.sel); cb.checked ? sel.set(it.id, it) : sel.delete(it.id); updateSel(); }));
  $$("[data-all]", box).forEach(b => b.addEventListener("click", () => {
    const c = scanData.categories.find(x => x.key === b.dataset.all);
    const all = c.items.filter(i => i.trashable).every(i => sel.has(i.id));
    c.items.filter(i => i.trashable).forEach(i => { all ? sel.delete(i.id) : sel.set(i.id, i); const cb = $(`[data-sel="${i.id}"]`); if (cb) cb.checked = !all; });
    b.txt = all ? "Tout sélectionner" : "Tout désélectionner"; updateSel(); }));
  $$("[data-reveal]", box).forEach(b => b.addEventListener("click", e => { e.preventDefault(); post("/api/reveal", { id: b.dataset.reveal }); }));
  updateSel();
}
const findItem = id => scanData.categories.flatMap(c => c.items).find(i => i.id === id);
function updateSel() {
  const total = [...sel.values()].reduce((a, i) => a + i.size, 0);
  $("#sel-text").innerHTML = `<b>${sel.size}</b> élément${sel.size > 1 ? "s" : ""} · ${fmtBytes(total)}`;
  $("#selbar").hidden = !(view === "storage" && sel.size);
}
$("#sel-clear").addEventListener("click", () => { sel.clear(); $$("[data-sel]").forEach(c => c.checked = false); updateSel(); });
$("#sel-trash").addEventListener("click", async () => {
  const items = [...sel.values()], total = items.reduce((a, i) => a + i.size, 0);
  const personal = items.some(i => scanData.categories.find(c => c.key === "big").items.includes(i));
  const ok = await modal(`Mettre ${items.length} élément${items.length > 1 ? "s" : ""} à la Corbeille ?`,
    `<p>Total : <b>${fmtBytes(total)}</b>. Rien n'est effacé : tu peux tout remettre depuis la Corbeille du Finder.</p>
     ${personal ? `<p><b>Attention :</b> la sélection contient des fichiers personnels.</p>` : ""}
     <ul>${items.slice(0, 20).map(i => `<li>${esc(i.name)} · ${fmtBytes(i.size)}</li>`).join("")}${items.length > 20 ? `<li>… et ${items.length - 20} autres</li>` : ""}</ul>
     <p>La place sera vraiment libérée quand tu videras la Corbeille.</p>`,
    [{ label: "Annuler", value: false }, { label: "Mettre à la Corbeille", value: true, cls: "primary" }]);
  if (!ok) return;
  $("#sel-trash").disabled = true;
  try {
    const r = await post("/api/trash", { ids: items.map(i => i.id) });
    const done = new Set(r.done);
    const moved = items.filter(i => done.has(i.id)).reduce((a, i) => a + i.size, 0);
    for (const id of r.done) { const row = $(`.item[data-id="${id}"]`); if (row) { row.classList.add("gone"); setTimeout(() => row.remove(), 400); } sel.delete(id); }
    for (const c of scanData.categories) c.items = c.items.filter(i => !done.has(i.id));
    if (r.done.length) toast(`${r.done.length} élément${r.done.length > 1 ? "s" : ""} mis à la Corbeille (<span class="freed">${fmtBytes(moved)}</span>). Vide la Corbeille pour récupérer la place.`, "ok", 8000);
    if (r.failed.length) toast(`${r.failed.length} élément${r.failed.length > 1 ? "s" : ""} non déplacé${r.failed.length > 1 ? "s" : ""} : macOS les protège ou ils sont en cours d'utilisation.`, "err", 8000);
    setTimeout(renderCats, 450);
  } finally { $("#sel-trash").disabled = false; updateSel(); }
});
$("#empty-trash").addEventListener("click", async () => {
  const ok = await modal("Vider la Corbeille ?",
    `<p>C'est le seul geste définitif d'Auspex : <b>tout ce qui est dans la Corbeille sera effacé pour de bon</b>, y compris ce que tu y avais mis toi-même.</p>
     <p>La première fois, macOS te demandera d'autoriser Auspex à piloter le Finder.</p>
     <p>Tape <b>VIDER</b> pour confirmer :</p><input type="text" id="confirm-txt" autocomplete="off" spellcheck="false">`,
    [{ label: "Annuler", value: false }, { label: "Vider définitivement", value: true, cls: "danger",
       check: () => $("#confirm-txt").value.trim().toUpperCase() === "VIDER" }]);
  if (!ok) return;
  const b = $("#empty-trash"); b.disabled = true; b.txt = "Vidage…";
  try {
    const r = await post("/api/empty-trash", { confirm: "VIDER" });
    toast(r.ok ? `${esc(r.msg)} Place récupérée : <span class="freed">${fmtBytes(Math.max(0, r.free_delta))}</span>` : esc(r.msg), r.ok ? "ok" : "err", 9000);
  } finally { b.disabled = false; b.txt = "Vider la Corbeille…"; }
});

// ---------------------------------------------------------------- outils de maintenance
const LOCK = `<svg class="lock" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
const TOOLS = [
  { id: "purge", admin: true, title: "Vider le cache disque (purge)", btn: "Purger",
    text: "Rend disponible la mémoire que macOS utilise comme cache de fichiers. Ne ferme aucune appli. Utile avant un gros jeu ou un export.",
    meta: "Instantané. Résultat : mémoire libre avant → après." },
  { id: "dns", admin: true, title: "Vider le cache DNS", btn: "Vider",
    text: "Oublie les adresses de sites mémorisées. À faire quand un site ne s'ouvre plus alors qu'Internet marche, ou après un changement de box.",
    meta: "Instantané. Résultat : temps de résolution d'un site." },
  { id: "verify", title: "Vérifier le SSD", btn: "Vérifier",
    text: "Contrôle le système de fichiers (APFS) du SSD en lecture seule, comme S.O.S. dans Utilitaire de disque, sans rien modifier.",
    meta: "Environ 15 s. Résultat : verdict et remarques." },
  { id: "finder", title: "Relancer le Finder", btn: "Relancer",
    text: "Quand le Finder ne répond plus, que le bureau ou une fenêtre est figé. Les fenêtres du Finder se rouvrent.",
    meta: "2 s. Aucune donnée perdue." },
  { id: "dock", title: "Relancer le Dock", btn: "Relancer",
    text: "Quand le Dock, Mission Control ou le changement d'appli (⌘⇥) se bloque.",
    meta: "2 s. Aucune donnée perdue." },
  { id: "spotlight", admin: true, slow: true, title: "Reconstruire l'index Spotlight", btn: "Reconstruire",
    text: "Quand la recherche Spotlight ne trouve plus des fichiers qui existent. Efface l'index et le refait entièrement.",
    meta: "De 30 min à quelques heures en arrière-plan : le Mac chauffe un peu pendant ce temps." },
];
function renderTools() {
  $("#tools").innerHTML = TOOLS.map(t => `<div class="tool" id="tool-${t.id}">
    <h3>${t.admin ? LOCK : ""}${esc(t.title)}</h3><p>${esc(t.text)}</p><p class="meta">${esc(t.meta)}</p>
    <div class="res" hidden></div>
    <div class="foot"><span class="meta">${t.admin ? "Mot de passe demandé" : "Sans mot de passe"}</span>
      <button class="${t.slow ? "ghost" : "primary"} small" data-tool="${t.id}">${esc(t.btn)}</button></div></div>`).join("");
  $$("[data-tool]").forEach(b => b.addEventListener("click", () => runTool(TOOLS.find(t => t.id === b.dataset.tool), b)));
}
async function runTool(t, b) {
  if (t.admin || t.slow) {
    const ok = await modal(t.title + " ?", `<p>${esc(t.text)}</p><p class="hint">${esc(t.meta)}</p>` +
      (t.admin ? `<p>macOS va te demander ton mot de passe dans sa propre fenêtre.</p>` : ""),
      [{ label: "Annuler", value: false }, { label: t.btn, value: true, cls: "primary" }]);
    if (!ok) return;
  }
  const card = $("#tool-" + t.id), res = $(".res", card), label = b.textContent;
  b.disabled = true; b.txt = t.admin ? "Mot de passe…" : "En cours…";
  try {
    const r = await post("/api/tool", { id: t.id, confirm: t.id });
    let html = esc(r.msg || "");
    if (t.id === "purge" && r.ok) {
      html = `Mémoire libre : ${fmtBytes(r.before.free)} → <b>${fmtBytes(r.after.free)}</b> (<span class="freed">+${fmtBytes(Math.max(0, r.freed))}</span>). Cache de fichiers : ${fmtBytes(r.before.cache)} → ${fmtBytes(r.after.cache)}.`;
      loadVm();
    }
    if (r.details && r.details.length) html += `<details><summary class="meta">Détails techniques</summary><ul>${r.details.map(d => `<li>${esc(d)}</li>`).join("")}</ul></details>`;
    res.innerHTML = html; res.cn = "res " + (r.ok ? "ok" : "err"); res.hidden = false;
    toast(r.ok ? `${esc(t.title)} : terminé.` : esc(r.msg), r.ok ? "ok" : "err");
  } catch (e) { /* toast déjà affiché */ }
  b.disabled = false; b.txt = label;
}
renderTools();

async function loadStartup() {
  try {
    const items = await (await fetch("/api/startup")).json();
    $("#startup").innerHTML = items.length ? items.map(i => `<div class="st-item">
      <b>${esc(i.label)}</b><span class="tag ${i.loaded && !i.disabled ? "on" : ""}">${i.disabled ? T("désactivé", "disabled") : i.pid ? T("en marche", "running") : i.loaded ? T("prêt", "ready") : T("pas chargé", "not loaded")}</span>
      ${i.rss ? `<span class="st-mem">${fmtBytes(i.rss)}</span>` : ""}
      ${i.scope === "ton compte" ? `<button class="ghost small" data-agent="${esc(i.label)}" data-en="${i.disabled ? 1 : 0}">${i.disabled ? T("Réactiver", "Turn back on") : T("Désactiver", "Turn off")}</button>` : ""}
      <small>${esc(i.when)} · ${esc(i.scope)}${i.program ? " · " + esc(i.program) : ""}</small></div>`).join("")
      : `<p class="empty">Aucun programme lancé automatiquement en dehors de macOS.</p>`;
    $$("[data-agent]").forEach(b => b.addEventListener("click", async () => {
      const en = b.dataset.en === "1";
      if (!en && !await modal(T(`Désactiver ${b.dataset.agent} ?`, `Turn off ${b.dataset.agent}?`),
        T(`<p>Il s'arrête maintenant et ne se relancera plus tout seul. Rien n'est supprimé : tu peux le réactiver ici à tout moment.</p><p>Si c'est le service de mise à jour d'une appli, celle-ci ne se mettra plus à jour toute seule.</p>`,
          `<p>It stops now and won't start by itself again. Nothing is deleted: you can turn it back on here at any time.</p><p>If it is an app's update service, that app won't update itself anymore.</p>`),
        [{ label: T("Annuler", "Cancel"), value: false }, { label: T("Désactiver", "Turn off"), value: true, cls: "primary" }])) return;
      const r = await post("/api/startup/toggle", { label: b.dataset.agent, enable: en });
      toast(esc(r.msg), r.ok ? "ok" : "err");
      loadStartup();
    }));
  } catch (e) { $("#startup").innerHTML = `<p class="empty">Lecture impossible.</p>`; }
}
$("#startup-refresh").addEventListener("click", loadStartup);

// ---------------------------------------------------------------- désinstalleur
let unApps = [], unCur = null;
async function loadUnApps() {
  try { unApps = await (await fetch("/api/uninstall/apps")).json(); } catch (e) { unApps = []; }
  $("#un-apps").innerHTML = unApps.length ? unApps.map(a => `<button class="un-app ${unCur && unCur.app === a.id ? "on" : ""}" data-un="${a.id}">
      <b>${esc(a.name)}</b><small>${esc(a.version ? "v" + a.version + " · " : "")}${esc(a.where)}${a.store ? " · App Store" : ""}${a.running ? " · ouverte" : ""}</small></button>`).join("")
    : `<p class="empty">Aucune appli tierce trouvée.</p>`;
  $$("[data-un]").forEach(b => b.addEventListener("click", () => inspectApp(b.dataset.un)));
  if (unCur && !unApps.some(a => a.id === unCur.app)) { unCur = null; $("#un-detail").innerHTML = `<p class="empty">← Choisis une appli.</p>`; }
}
async function inspectApp(id) {
  $$(".un-app").forEach(b => b.classList.toggle("on", b.dataset.un === id));
  $("#un-detail").innerHTML = `<p class="empty">Recherche de ce qu'elle a laissé…</p>`;
  const r = await (await fetch("/api/uninstall/inspect?id=" + encodeURIComponent(id))).json();
  if (!r.ok) { $("#un-detail").innerHTML = `<p class="empty">${esc(r.msg)}</p>`; return; }
  const a = unApps.find(x => x.id === id) || {};
  unCur = { app: id, items: r.items, name: r.app.name, running: a.running };
  $("#un-detail").innerHTML = `<h3 class="sub" style="margin-top:0">${esc(r.app.name)} <small class="hint">${esc(r.app.bundle)}</small></h3>
    ${r.items.map(i => `<label class="un-row ${i.kind}"><input type="checkbox" data-uid="${i.id}" ${i.kind !== "maybe" ? "checked" : ""}>
      <span><span class="lab">${esc(i.label)}</span><small>${esc(i.path)}</small></span>
      <b>${i.size == null ? "?" : fmtBytes(i.size)}</b></label>`).join("")}
    <div class="un-foot"><span class="hint" id="un-sum"></span>
      <button class="danger small" id="un-go">Mettre à la Corbeille</button></div>
    ${a.running ? `<p class="hint">Elle est ouverte : quitte-la avant.</p>` : ""}`;
  const sum = () => { const sel = unCur.items.filter(i => $(`[data-uid="${i.id}"]`).checked);
    $("#un-sum").txt = `${sel.length} élément(s) · ${fmtBytes(sel.reduce((t, i) => t + (i.size || 0), 0))}`; return sel; };
  $$("[data-uid]").forEach(c => c.addEventListener("change", sum)); sum();
  $("#un-go").addEventListener("click", async () => {
    const sel = sum(); if (!sel.length) return;
    const withApp = sel.some(i => i.kind === "app");
    const ok = await modal(withApp ? `Désinstaller ${unCur.name} ?` : `Nettoyer les restes de ${unCur.name} ?`,
      `<p><b>${sel.length}</b> élément(s), <b>${fmtBytes(sel.reduce((t, i) => t + (i.size || 0), 0))}</b>, vont dans la Corbeille.</p>
       ${sel.some(i => i.kind === "maybe") ? `<p>Tu as coché des dossiers « à vérifier » : assure-toi qu'ils ne servent pas à une autre appli.</p>` : ""}
       <p>Tu peux tout récupérer depuis la Corbeille (clic droit → Remettre) tant qu'elle n'est pas vidée.</p>`,
      [{ label: "Annuler", value: false }, { label: "Mettre à la Corbeille", value: true, cls: "danger" }]);
    if (!ok) return;
    const before = last ? last.disk.free : null;
    const res = await post("/api/uninstall", { app: unCur.app, ids: sel.map(i => i.id), confirm: "CORBEILLE" });
    toast(esc(res.msg), res.ok ? "ok" : "err", 9000);
    if (res.done && res.done.length) { unCur = null; $("#un-detail").innerHTML = `<p class="empty">${esc(res.msg)}</p>`; loadUnApps(); }
  });
}
$("#un-refresh").addEventListener("click", loadUnApps);

// ================================================================ Auspex 3 : historique, diagnostic, bilan, doublons
const fdt = (t, opt) => new Date(t * 1000).toLocaleString("fr-FR", opt || { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const fday = t => new Date(t * 1000).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
const fdur = s => s == null ? "en cours" : s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, "0")} s` : `${Math.floor(s / 3600)} h ${String(Math.floor(s % 3600 / 60)).padStart(2, "0")}`;
async function getJSON(u) { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return r.json(); }

// ---------------------------------------------------------------- graphique temporel (historique)
const tip = document.createElement("div"); tip.cn = "tip"; tip.hidden = true; document.body.appendChild(tip);
function tsChart(canvas, ts, series, o = {}) {
  // hauteur CSS mémorisée une fois : l'attribut height change dès qu'on redimensionne le canevas pour l'écran Retina
  if (!canvas.dataset.h) canvas.dataset.h = canvas.getAttribute("height");
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = +canvas.dataset.h;
  canvas.style.height = h + "px";
  if (!w) return;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const x = canvas.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const padL = 40, padR = 8, padT = 6, padB = 20;
  let lo = o.min ?? Infinity, hi = o.max ?? -Infinity;
  for (const s of series) for (const v of s.vals) if (v != null) { if (o.min == null) lo = Math.min(lo, v); if (o.max == null) hi = Math.max(hi, v); }
  if (!isFinite(lo) || !isFinite(hi)) { x.fillStyle = C.ink3; x.font = "12px -apple-system"; x.fillText("Pas encore de données sur cette période.", padL, h / 2); canvas._d = null; return; }
  if (hi - lo < (o.span || 1)) { const m = (hi + lo) / 2; lo = o.min ?? m - (o.span || 1) / 2; hi = lo + (o.span || 1); }
  const t0 = ts[0], t1 = ts[ts.length - 1] || t0 + 1;
  const X = t => padL + (w - padL - padR) * (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0));
  const Y = v => padT + (h - padT - padB) * (1 - (v - lo) / (hi - lo));
  x.font = "10px -apple-system"; x.lineWidth = 1;
  for (const g of [lo, (lo + hi) / 2, hi]) {
    const y = Math.round(Y(g)) + .5; x.strokeStyle = C.line; x.beginPath(); x.moveTo(padL, y); x.lineTo(w - padR, y); x.stroke();
    x.fillStyle = C.ink3; x.textAlign = "right"; x.fillText((o.fmt || nf)(g), padL - 5, y + 3);
  }
  x.textAlign = "center";
  const span = t1 - t0, n = 4;
  for (let i = 0; i <= n; i++) { const t = t0 + span * i / n; x.fillText(span > 2 * 86400 ? fday(t) : fdt(t, { hour: "2-digit", minute: "2-digit" }), Math.min(w - 30, Math.max(padL + 20, X(t))), h - 5); }
  const gap = (o.step || 60) * 3;   // trou dans la courbe quand le Mac était éteint ou en veille
  for (const s of series) {
    const col = C[s.color] || s.color; x.strokeStyle = col; x.lineWidth = s.width || 1.6; x.lineJoin = "round"; x.beginPath();
    let on = false, prev = null;
    s.vals.forEach((v, i) => {
      if (v == null || (prev != null && ts[i] - prev > gap)) on = false;
      if (v != null) { const px = X(ts[i]), py = Y(v); on ? x.lineTo(px, py) : x.moveTo(px, py); on = true; }
      prev = ts[i];
    });
    x.stroke();
    // point isolé (début de l'historique, ou entre deux mises en veille) : un petit rond, sinon il serait invisible
    x.fillStyle = col;
    s.vals.forEach((v, i) => {
      if (v == null) return;
      const l = i > 0 && s.vals[i - 1] != null && ts[i] - ts[i - 1] <= gap, r = i < s.vals.length - 1 && s.vals[i + 1] != null && ts[i + 1] - ts[i] <= gap;
      if (!l && !r) { x.beginPath(); x.arc(X(ts[i]), Y(v), 2.5, 0, 7); x.fill(); }
    });
  }
  canvas._d = { ts, series, X, padL, padR, w, o };
}
function attachTip(canvas) {
  canvas.addEventListener("mousemove", e => {
    const d = canvas._d; if (!d || !d.ts.length) { tip.hidden = true; return; }
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left;
    let best = 0, bd = Infinity; d.ts.forEach((t, i) => { const dd = Math.abs(d.X(t) - mx); if (dd < bd) { bd = dd; best = i; } });
    tip.innerHTML = `<b>${esc(fdt(d.ts[best]))}</b><br>` + d.series.map(s => `${esc(s.label)} : ${s.vals[best] == null ? "—" : esc((s.fmt || d.o.fmt || nf)(s.vals[best]))}`).join("<br>");
    tip.hidden = false; tip.style.left = Math.min(innerWidth - 220, e.clientX + 14) + "px"; tip.style.top = (e.clientY + 14) + "px";
  });
  canvas.addEventListener("mouseleave", () => { tip.hidden = true; });
}
$$(".hc").forEach(attachTip);

let histDays = 7, histData = null;
async function loadHistory() {
  try { histData = await getJSON(`/api/history/series?days=${histDays}&points=360`); } catch (e) { histData = null; }
  drawHistory();
  loadWear();
}
function drawHistory() {
  const d = histData; if (!d) return;
  $("#hist-since").txt = d.since ? `Historique depuis le ${fdt(d.since, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })} · un point = ${d.step >= 3600 ? d.step / 3600 + " h" : d.step / 60 + " min"}` : "L'historique commence : reviens dans quelques minutes.";
  const T = d.ts, st = d.step, deg = v => nf(v) + " °C", W = v => nf(v, 1) + " W";
  tsChart($("#hc-temp"), T, [{ vals: d.cpu_t, color: "cobalt", label: "CPU moyenne", fmt: deg }, { vals: d.cpu_t_max, color: "red", label: "CPU pointe", width: 1, fmt: deg }, { vals: d.gpu_t, color: "gpu", label: "GPU", width: 1.2, fmt: deg }], { fmt: deg, span: 10, step: st });
  tsChart($("#hc-mem"), T, [{ vals: d.pressure, color: "cobalt", label: "Pression", fmt: v => nf(v) + " %" }, { vals: d.swap_gb.map(v => v == null ? null : v * 10), color: "amber", label: "Swap", fmt: v => nf(v / 10, 2) + " Go" }], { min: 0, max: 100, fmt: v => nf(v) + " %", step: st });
  tsChart($("#hc-power"), T, [{ vals: d.sys_w, color: "teal", label: "Machine", fmt: W }, { vals: d.dc_in_w.map(v => v != null && v < 0.5 ? null : v), color: "amber", label: "Entrée câble", fmt: W }], { min: 0, fmt: v => nf(v) + " W", span: 5, step: st });
  tsChart($("#hc-batt"), T, [{ vals: d.batt_pct, color: "teal", label: "Charge", fmt: v => nf(v) + " %" }], { min: 0, max: 100, fmt: v => nf(v) + " %", step: st });
  tsChart($("#hc-net"), T, [{ vals: d.inet_ms, color: "cobalt", label: "Latence", fmt: v => nf(v) + " ms" }, { vals: d.inet_loss, color: "red", label: "Pertes", width: 1, fmt: v => nf(v) + " %" }], { min: 0, fmt: v => nf(v), span: 20, step: st });
  tsChart($("#hc-disk"), T, [{ vals: d.disk_free_gb, color: "cobalt", label: "Libre", fmt: v => nf(v, 1) + " Go" }], { fmt: v => nf(v) + " Go", span: 4, step: st });
}
$$("#v-history .seg button").forEach(b => b.addEventListener("click", () => {
  $$("#v-history .seg button").forEach(x => x.classList.toggle("on", x === b)); histDays = +b.dataset.days; loadHistory();
}));
addEventListener("resize", () => { if (view === "history") drawHistory(); });
$("#hist-export").addEventListener("click", async () => {
  try { const r = await post("/api/history/export", { days: histDays }); toast(esc(r.msg), r.ok ? "ok" : "err", 8000); } catch (e) { /* déjà signalé */ }
});

async function loadWear() {
  let r; try { r = await getJSON("/api/battery"); } catch (e) { return; }
  const b = r.now || {}, p = r.projection || {};
  const proj = p.date_80 ? `Vers le <b>${esc(new Date(p.date_80).toLocaleDateString("fr-FR", { month: "long", year: "numeric" }))}</b> (tendance mesurée sur ${p.days_of_data} jours).`
    : `Il faut au moins <b>14 jours de relevés</b> pour une projection sérieuse (${p.days_of_data || 0} jour${p.days_of_data > 1 ? "s" : ""} pour l'instant). Auspex note la capacité une fois par jour.`;
  const cyc = p.date_cycles_design ? `Au rythme mesuré (${nf(p.cycles_per_day, 2)} cycle/jour), les ${b.cycles_design} cycles seraient atteints vers ${esc(new Date(p.date_cycles_design).toLocaleDateString("fr-FR", { month: "long", year: "numeric" }))}.` : "";
  $("#wear-body").innerHTML = b.health_pct == null ? `<p class="empty">Pas de batterie détectée.</p>` : `
    <div class="wear">
      <div class="stat"><small>Capacité maximale (comme Apple)</small><b>${nf(b.apple_pct != null ? b.apple_pct : b.health_pct, 0)} %</b><small>mesure brute du jour : ${b.full_mah} mAh sur ${b.design_mah} (${nf(b.health_pct, 1)} %)</small></div>
      <div class="stat"><small>Cycles</small><b>${b.cycles}</b><small>Apple garantit 80 % de capacité jusqu'à ${b.cycles_design || 1000} cycles</small></div>
      <div class="stat"><small>Passage sous 80 %</small><b>${p.date_80 ? esc(new Date(p.date_80).toLocaleDateString("fr-FR", { month: "short", year: "numeric" })) : "—"}</b><small>${p.date_80 ? "projection" : "en attente de données"}</small></div>
    </div>
    <p class="hint">${proj} ${cyc} Une batterie s'use plus vite au début, puis plus lentement : la projection se précise avec le temps.</p>`;
}

// ---------------------------------------------------------------- diagnostic
let diagData = null, diagFilter = "all", energyH = 24;
const KIND_LABEL = { crash: "Plantages", memory: "Mémoire saturée", panic: "Paniques", hang: "Blocages", fault: "Erreurs internes", cpu: "Processeur", disk: "Écritures SSD", wakeups: "Réveils" };
const KIND_DOT = { panic: "bad", crash: "warn", memory: "warn", hang: "warn", fault: "info", cpu: "info", disk: "info", wakeups: "info" };
async function loadSelf() {
  let r; try { r = await getJSON("/api/errors"); } catch (e) { return; }
  const kv = (k, v) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`;
  $("#self-kv").innerHTML = kv(T("Mémoire utilisée par le moteur", "Memory used by the engine"), fmtBytes(r.rss))
    + kv(T("Processeur en moyenne depuis le lancement", "Average CPU since launch"), `${nf(100 * r.cpu_s / Math.max(1, r.up_s), 1)} %`)
    + kv(T("En marche depuis", "Running for"), `${Math.floor(r.up_s / 3600)} h ${String(Math.floor(r.up_s / 60) % 60).padStart(2, "0")}`);
  $("#self-err").innerHTML = r.lines.length ? r.lines.map(l => { const [when, where, ...rest] = l.split(" · ");
      return `<div class="ev"><i class="dot warn"></i><span>${esc(where || "")}<small>${esc(rest.join(" · "))}</small></span><time>${esc(when || "")}</time></div>`; }).join("")
    : `<p class="empty">${T("Aucune erreur : tout fonctionne.", "No errors: everything works.")}</p>`;
}
$("#self-refresh").addEventListener("click", loadSelf);
async function loadDiag() {
  loadSelf(); loadSleep();
  try { diagData = await getJSON("/api/diag"); } catch (e) { return; }
  const d = diagData;
  const boots = d.boots || [];
  $("#dg-boots").innerHTML = (d.unexpected.length ? `<p class="hint">Un démarrage sans arrêt propre juste avant = coupure de courant, batterie vide, arrêt forcé (bouton maintenu) ou plantage.</p>` : `<p class="hint">Aucun redémarrage imprévu sur 30 jours.</p>`)
    + boots.slice(0, 8).map(b => `<div class="ev"><i class="dot ${b.clean ? "" : b.panic ? "bad" : "warn"}"></i>
      <span>${b.clean ? (b.first_record ? "Démarrage (début du journal)" : "Démarrage normal") : b.panic ? "Redémarrage après une panique du noyau" : "Redémarrage imprévu"}</span><time>${esc(fdt(b.ts))}</time></div>`).join("");
  const outs = d.outages || [];
  const KO = { wifi: "Wi-Fi coupé", box: "Box injoignable", internet: "Internet coupé (box OK)" };
  $("#dg-out").innerHTML = outs.length ? outs.slice(0, 30).map(o => `<div class="ev"><i class="dot ${o.kind === "internet" ? "warn" : "bad"}"></i>
      <span>${esc(KO[o.kind] || o.kind)}<small>durée ${esc(fdur(o.seconds))}</small></span><time>${esc(fdt(o.start))}</time></div>`).join("")
    : `<p class="empty">Aucune coupure enregistrée${d.energy.samples ? "" : " (le suivi vient de commencer)"}.</p>`;
  renderEnergy();
  $("#dg-hogs").innerHTML = d.hogs.length ? d.hogs.slice(0, 8).map(h => `<div class="ev"><i class="dot info"></i>
      <span>${esc(h.name)}<small>${esc(h.label)}</small></span><time>${h.count} fois · dernière ${esc(fdt(h.last))}</time></div>`).join("")
    : `<p class="empty">Rien de signalé.</p>`;
  const kinds = Object.keys(d.count).filter(k => KIND_LABEL[k]);
  $("#dg-filter").innerHTML = `<button data-k="all" class="${diagFilter === "all" ? "on" : ""}">Tout</button>` + kinds.map(k => `<button data-k="${k}" class="${diagFilter === k ? "on" : ""}">${esc(KIND_LABEL[k])} (${d.count[k]})</button>`).join("");
  $$("#dg-filter button").forEach(b => b.addEventListener("click", () => { diagFilter = b.dataset.k; loadDiagReps(); $$("#dg-filter button").forEach(x => x.classList.toggle("on", x === b)); }));
  loadDiagReps();
}
function renderEnergy() {
  const e = energyH === 24 ? diagData.energy : diagData.energy7;
  const max = Math.max(0.1, ...e.items.map(i => i.avg_power));
  $("#dg-energy").innerHTML = e.items.length ? e.items.map(i => `<div class="ebar"><span title="${esc(i.name)}">${esc(i.name)}</span>
      <div class="bar"><i style="width:${100 * i.avg_power / max}%"></i></div><b>${nf(i.avg_power, 1)}</b></div>`).join("")
      + `<p class="hint">${e.samples} relevé${e.samples > 1 ? "s" : ""}. Chiffre = impact énergétique moyen (même unité que le Moniteur d'activité, 100 ≈ un cœur à fond).</p>`
    : `<p class="empty">Premier relevé dans 2 minutes : Auspex vient de commencer à noter qui consomme.</p>`;
}
$$("#dg-eseg button").forEach(b => b.addEventListener("click", () => {
  energyH = +b.dataset.h; $$("#dg-eseg button").forEach(x => x.classList.toggle("on", x === b)); if (diagData) renderEnergy();
}));
function loadDiagReps() {
  const reps = diagData.reports.filter(r => diagFilter === "all" || r.kind === diagFilter);
  $("#dg-reps").innerHTML = reps.length ? reps.slice(0, 60).map(r => `<div class="ev"><i class="dot ${KIND_DOT[r.kind] || "info"}"></i>
      <span>${esc(r.name)} · ${esc(r.label)}${r.detail ? `<small>${esc(r.detail)}</small>` : ""}</span>
      <time>${esc(fdt(r.ts))} <button class="linkbtn" data-rts="${r.ts}">Afficher</button></time></div>`).join("")
    : `<p class="empty">Aucun incident.</p>`;
  $$("[data-rts]").forEach(b => b.addEventListener("click", () => post("/api/diag/reveal", { ts: +b.dataset.rts })));
}

// ---------------------------------------------------------------- bilan de santé
const ckRing = ring($("#ck-ring"), 220, 18);
let ckTimer = null;
const scoreColor = s => s >= 85 ? C.teal : s >= 70 ? C.cobalt : s >= 50 ? C.amber : C.red;
async function loadCheckup() {
  let st; try { st = await getJSON("/api/checkup"); } catch (e) { return; }
  $("#ck-prog").hidden = !st.running; $("#ck-run").disabled = st.running;
  if (st.running) { $("#ck-bar").style.width = (100 * st.progress) + "%"; $("#ck-step").txt = st.step; clearTimeout(ckTimer); ckTimer = setTimeout(loadCheckup, 800); }
  const r = st.result;
  if (r && r.score != null) {
    ckRing(r.score / 100, scoreColor(r.score), String(r.score), "sur 100");
    $("#ck-grade").txt = r.grade;
    $("#ck-when").txt = `Bilan du ${fdt(r.ts, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}. Il ne modifie rien sur le Mac.`;
    $("#ck-list").innerHTML = r.checks.map(c => `<div class="ck-row"><i class="dot ${c.status === "ok" ? "" : c.status}"></i>
      <b>${esc(c.area)}<small>${esc(c.title)}</small></b>
      <span class="val">${esc(c.value || "—")}<small>${esc(c.advice)}</small></span>
      <span class="lost">${c.lost ? "−" + c.lost : "✓"}</span>
      ${c.fix ? `<button class="ghost small ck-open" data-fix='${esc(JSON.stringify(c.fix))}'>${esc(T(c.fix.label, c.fix.label))}</button>` : ""}</div>`).join("");
  } else if (r && r.error) { $("#ck-list").innerHTML = `<p class="empty">Le bilan a échoué : ${esc(r.error)}</p>`; }
  else ckRing(0, C.line, "—", "");
  if (st.stale && !ckAuto) { ckAuto = true; post("/api/checkup/start", {}).then(() => setTimeout(loadCheckup, 300)).catch(() => {}); }
  loadActions();
}
let ckAuto = false;   // bilan périmé (plus d'un jour ou avant le redémarrage) : relancé une fois tout seul
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-fix]");
  if (!b) return;
  const f = JSON.parse(b.dataset.fix);
  if (f.kind === "go") { location.hash = f.id; return; }
  if (f.kind === "open") { post("/api/open-settings", { pane: f.id }).catch(() => {}); return; }
  if (f.kind === "clean") {
    location.hash = "storage";
    await loadCare();
    if (cleanData && cleanData.count) $("#clean-btn").click(); else toast(T("Rien à nettoyer sans risque pour l'instant.", "Nothing safe to clean right now."));
    return;
  }
  if (f.kind === "tool") {
    b.disabled = true;
    let r; try { r = await post("/api/tool", { id: f.id, confirm: f.id }); } catch (err) { b.disabled = false; return; }
    toast(esc(r.msg || (r.ok ? "Fait." : "Échec.")), r.ok ? "ok" : "err");
    b.disabled = false;
    if (f.then) location.hash = f.then;
    else if (r.ok) post("/api/checkup/start", {}).then(() => setTimeout(loadCheckup, 300)).catch(() => {});
  }
});
async function loadActions() {
  let rep; try { rep = await getJSON("/api/report"); } catch (e) { return; }
  const a = rep.actions || [];
  $("#ck-actions").innerHTML = a.length ? a.slice(0, 20).map(x => `<div class="ev"><i class="dot ${x.ok ? "" : "warn"}"></i>
    <span>${esc(x.what)}<small>${esc(x.detail)}</small></span><time>${esc(fdt(x.ts))}</time></div>`).join("") : `<p class="empty">Aucune action enregistrée.</p>`;
}
$("#ck-run").addEventListener("click", async () => {
  try { await post("/api/checkup/start", {}); } catch (e) { return; }
  $("#ck-prog").hidden = false; setTimeout(loadCheckup, 300);
});

// ---------------------------------------------------------------- rapport de maintenance (PDF)
async function makeReport() {
  let r; try { r = await getJSON("/api/report"); } catch (e) { toast("Rapport impossible : serveur injoignable.", "err"); return; }
  const m = r.machine || {}, n = r.now || {}, b = (r.battery || {}).now || {}, p = (r.battery || {}).projection || {}, ck = r.checkup;
  const s7 = r.stats7 || {}, s30 = r.stats30 || {};
  const row = (k, v) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`;
  const d = n.disk || {};
  const hrs = m2 => m2 ? `${Math.round(m2 / 60)} h de mesures` : "pas encore d'historique";
  const html = `
    <h1>Rapport de maintenance</h1>
    <p class="meta">${esc(fdt(r.ts, { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }))} · Auspex ${esc(r.version)}</p>
    <section><h2>Machine</h2><table>
      ${row("Nom", esc(m.host || "—"))}${row("Modèle", esc(m.model || "—"))}${row("Puce", esc(m.chip || "—") + (m.mem_gb ? ` · ${m.mem_gb} Go de mémoire` : ""))}
      ${row("Système", esc(m.macos || "—"))}${row("Session", esc(fmtUptime(n.uptime || 0)))}</table></section>
    <section><h2>Note de santé</h2>${ck ? `<p><span class="score">${ck.score}/100</span> &nbsp; ${esc(ck.grade)} <span class="meta">(bilan du ${esc(fdt(ck.ts))})</span></p>
      <table>${ck.checks.map(c => `<tr><th>${esc(c.area)} · ${esc(c.title)}</th><td><span class="${c.status}">${esc(c.value || "—")}</span><br><span class="meta">${esc(c.advice)}</span></td></tr>`).join("")}</table>`
      : `<p class="meta">Aucun bilan lancé : page Bilan de santé → Lancer le bilan, puis régénère ce rapport.</p>`}</section>
    <section><h2>Stockage et batterie</h2><table>
      ${row("SSD", d.total ? `${nf(d.free / 1e9)} Go libres sur ${nf(d.total / 1e9)} Go` : "—")}
      ${row("Batterie", b.health_pct != null ? `capacité maximale ${nf(b.apple_pct != null ? b.apple_pct : b.health_pct, 0)} % (mesure brute ${b.full_mah} / ${b.design_mah} mAh) · ${b.cycles} cycles sur ${b.cycles_design || 1000}` : "—")}
      ${row("Projection 80 %", p.date_80 ? esc(new Date(p.date_80).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })) : `en attente (${p.days_of_data || 0} j de relevés, 14 j nécessaires)`)}</table></section>
    <section><h2>Suivi sur 7 et 30 jours</h2><table>
      ${row("Température CPU maximale", `${s7.cpu_t_max != null ? nf(s7.cpu_t_max) + " °C (7 j)" : "—"} · ${s30.cpu_t_max != null ? nf(s30.cpu_t_max) + " °C (30 j)" : "—"}`)}
      ${row("Swap maximal (7 j)", s7.swap_max_gb != null ? nf(s7.swap_max_gb, 2) + " Go" : "—")}
      ${row("Espace libre minimal (7 j)", s7.disk_free_min_gb != null ? nf(s7.disk_free_min_gb) + " Go" : "—")}
      ${row("Couverture", esc(hrs(s30.minutes)))}</table></section>
    <section><h2>Incidents (30 jours)</h2><table>
      ${row("Redémarrages imprévus", String((r.diag.unexpected || []).length) + ((r.diag.unexpected || []).length ? " : " + r.diag.unexpected.map(u => esc(fdt(u.ts))).join(", ") : ""))}
      ${row("Paniques du noyau", String(r.diag.count.panic || 0))}${row("Plantages d'applis", String(r.diag.count.crash || 0))}
      ${row("Mémoire saturée", String(r.diag.count.memory || 0))}
      ${row("Coupures réseau", r.outages.length ? r.outages.slice(0, 8).map(o => `${esc(fdt(o.start))} (${esc(fdur(o.seconds))}, ${esc(o.kind)})`).join("<br>") : "aucune")}
      ${row("Processus signalés par macOS", r.diag.hogs.length ? r.diag.hogs.map(h => `${esc(h.name)} : ${esc(h.label.toLowerCase())} (${h.count}×)`).join("<br>") : "aucun")}
      ${row("Plus gourmands en énergie (7 j)", r.energy.items.length ? r.energy.items.map(i => `${esc(i.name)} (${nf(i.avg_power, 1)})`).join(", ") : "pas encore de relevés")}</table></section>
    <section><h2>Interventions réalisées par Auspex (30 jours)</h2>${(r.actions || []).length ? `<table>${r.actions.slice(0, 25).map(a => `<tr><th>${esc(fdt(a.ts))}</th><td>${esc(a.what)} : ${esc(a.detail)}${a.ok ? "" : " (échec)"}</td></tr>`).join("")}</table>` : `<p class="meta">Aucune.</p>`}</section>
    <div class="sign"><div>Intervenant</div><div>Observations</div></div>`;
  $("#report").innerHTML = html;
  document.body.classList.add("printing");
  const done = () => document.body.classList.remove("printing");
  if (IN_APP) { window.webkit.messageHandlers.auspex.postMessage("pdf"); setTimeout(done, 4000); }
  else { addEventListener("afterprint", done, { once: true }); window.print(); }
}
$("#ck-report").addEventListener("click", makeReport);
// réponse de l'app après l'enregistrement du PDF
window.auspexPdfDone = (ok, name) => { document.body.classList.remove("printing"); toast(ok ? `Rapport enregistré dans Documents : ${esc(name)}` : "Le rapport n'a pas pu être enregistré.", ok ? "ok" : "err", 9000); };

// ---------------------------------------------------------------- doublons et fichiers oubliés
let dpTimer = null, dpData = null;
async function loadDupes() {
  let st; try { st = await getJSON("/api/dupes"); } catch (e) { return; }
  dpData = st;
  $("#dp-prog").hidden = !st.running; $("#dp-scan").disabled = st.running;
  if (st.running) { $("#dp-bar").style.width = (100 * st.progress) + "%"; $("#dp-step").txt = st.phase; clearTimeout(dpTimer); dpTimer = setTimeout(loadDupes, 700); return; }
  if (!st.done) { $("#dp-out").innerHTML = ""; return; }
  const g = st.groups || [], o = st.old || [];
  $("#dp-out").innerHTML = `<p class="hint">${st.scanned} fichiers de plus de 1 Mo examinés en ${nf(st.elapsed, 1)} s${st.partial ? " (analyse arrêtée au bout de 2 min : relance-la pour la suite)" : ""}.</p>`
    + `<h3 class="sub">Doublons ${g.length ? `· ${fmtBytes(st.waste)} récupérables` : ""}</h3>`
    + (g.length ? g.map(x => `<div class="dp-group"><div>${esc(x.files[0].name)} · ${fmtBytes(x.size)} × ${x.files.length}</div>
        ${x.files.map(f => `<label class="dp-file"><input type="checkbox" data-dp="${f.id}" data-g="${x.id}" ${f.keep ? "" : "checked"}>
          <small>${esc(f.path)}</small>${f.keep ? `<span class="keep">à garder</span>` : `<span class="hint" style="margin:0">${esc(fdt(f.mtime, { day: "numeric", month: "short", year: "numeric" }))}</span>`}</label>`).join("")}</div>`).join("")
      : `<p class="empty">Aucun doublon.</p>`)
    + `<h3 class="sub">Gros fichiers oubliés (plus de 100 Mo, ni ouverts ni modifiés depuis 6 mois)</h3>`
    + (o.length ? o.map(f => `<label class="dp-file"><input type="checkbox" data-dp="${f.id}"><small>${esc(f.path)}</small>
        <span class="hint" style="margin:0">${fmtBytes(f.size)} · ${esc(fdt(f.last_use, { month: "short", year: "numeric" }))}</span></label>`).join("")
      : `<p class="empty">Aucun.</p>`)
    + ((g.length || o.length) ? `<div class="dp-foot"><span class="hint" id="dp-sum"></span><button class="primary" id="dp-trash">Mettre à la Corbeille</button></div>` : "");
  const sum = () => { const ids = $$("[data-dp]:checked").map(c => c.dataset.dp); const all = [...g.flatMap(x => x.files.map(f => ({ id: f.id, size: x.size }))), ...o.map(f => ({ id: f.id, size: f.size }))];
    const tot = all.filter(a => ids.includes(a.id)).reduce((t, a) => t + a.size, 0); if ($("#dp-sum")) $("#dp-sum").txt = `${ids.length} fichier(s) · ${fmtBytes(tot)}`; return { ids, tot }; };
  $$("[data-dp]").forEach(c => c.addEventListener("change", sum)); sum();
  const btn = $("#dp-trash");
  if (btn) btn.addEventListener("click", async () => {
    const { ids, tot } = sum(); if (!ids.length) return;
    for (const x of g) { const sel = $$(`[data-g="${x.id}"]:checked`).length; if (sel >= x.files.length) { toast(`Garde au moins une copie de « ${esc(x.files[0].name)} ».`, "err"); return; } }
    const ok = await modal(`Mettre ${ids.length} fichier(s) à la Corbeille ?`,
      `<p><b>${fmtBytes(tot)}</b> partent dans la Corbeille. Tu peux tout récupérer (clic droit → Remettre) tant qu'elle n'est pas vidée.</p>`,
      [{ label: "Annuler", value: false }, { label: "Mettre à la Corbeille", value: true, cls: "danger" }]);
    if (!ok) return;
    try { const r = await post("/api/dupes/trash", { ids, confirm: "CORBEILLE" }); toast(esc(r.msg), r.ok ? "ok" : "err", 8000); loadDupes(); } catch (e) { /* signalé */ }
  });
}
$("#dp-scan").addEventListener("click", async () => { try { await post("/api/dupes/scan", {}); } catch (e) { return; } $("#dp-prog").hidden = false; setTimeout(loadDupes, 300); });

// ================================================================ Auspex 3.1 : batterie et fluidité, réglages, raccourcis
let boostInfo = null;
async function loadBoostInfo() { try { boostInfo = await getJSON("/api/boost"); } catch (e) { boostInfo = null; } return boostInfo; }
function fluidity(p) { return p == null ? ["—", ""] : p < 50 ? ["Fluide", "teal"] : p < 75 ? ["Chargée", "amber"] : ["Saturée", "red"]; }
loadBoostInfo();

async function openBoost() {
  const info = await loadBoostInfo();
  if (!info) { toast("Serveur injoignable.", "err"); return; }
  const lp = info.lowpower || {}, b = info.battery || {};
  const cand = info.candidates || [];
  const html = `
    <p>Ce qui rend vraiment de la fluidité avec 8 Go : <b>fermer les applis lourdes qu'on n'utilise pas</b>. Leur mémoire est rendue tout de suite.
      La purge, elle, ne vide que le cache disque : gain visible mais temporaire.</p>
    <h3 class="sub">Applis lourdes en arrière-plan</h3>
    ${cand.length ? `<div class="bo-list">${cand.map(c => `<label class="bo-app"><input type="checkbox" data-bo="${c.pid}">
        <span>${esc(c.name)}<small>${c.idle ? "au repos" : `${nf(c.cpu, 1)} % de processeur : elle travaille peut-être`}</small></span>
        <b>${fmtBytes(c.rss)}</b></label>`).join("")}</div>
        <p class="hint">Rien n'est coché d'office. L'appli se ferme normalement : elle peut demander d'enregistrer.</p>`
      : `<p class="empty">Aucune appli de plus de 300 Mo en arrière-plan : rien à fermer.</p>`}
    <label class="bo-app" style="grid-template-columns:22px 1fr"><input type="checkbox" id="bo-purge"><span>Vider aussi le cache disque (purge)<small>Demande ton mot de passe dans une fenêtre de macOS.</small></span></label>
    <div id="bo-out"></div>
    <h3 class="sub">Batterie</h3>
    <div class="set-row" style="border-top:0"><span>Économie d'énergie sur batterie<small>Processeur un peu bridé, autonomie plus longue.</small></span>
      <label class="switch"><input type="checkbox" id="bo-lp-b" ${lp.battery ? "checked" : ""}><i></i></label></div>
    <div class="set-row"><span>Économie d'énergie sur secteur</span>
      <label class="switch"><input type="checkbox" id="bo-lp-c" ${lp.ac ? "checked" : ""}><i></i></label></div>
    <div class="set-row"><span>Limite de charge<small>${info.charge_limit == null ? "Réglage non lisible sur ce Mac."
        : info.charge_limit < 100 ? `La batterie s'arrête à ${info.charge_limit} % (elle monte parfois à 100 % pour se recalibrer) : c'est le meilleur réglage pour sa durée de vie.`
        : "Aucune : la batterie se charge à 100 %. Une limite à 80 % la ménage si le Mac reste souvent branché."}</small></span>
      <button class="ghost small" id="bo-limit">Réglages Batterie</button></div>
    ${b.health_pct != null ? `<p class="hint">Capacité maximale ${nf(b.apple_pct != null ? b.apple_pct : b.health_pct, 0)} % · ${b.cycles} cycles sur ${b.cycles_design || 1000}.</p>` : ""}`;
  const go = modal("Batterie et fluidité", html, [{ label: "Fermer", value: null }, { label: "Libérer la mémoire", value: "go", cls: "primary" }]);
  $("#bo-limit").addEventListener("click", () => post("/api/open-settings", { pane: "battery" }));
  for (const [id, scope] of [["#bo-lp-b", "battery"], ["#bo-lp-c", "ac"]]) {
    $(id).addEventListener("change", async e => {
      const want = e.target.checked;
      try { const r = await post("/api/lowpower", { scope, on: want }); toast(esc(r.msg), r.ok ? "ok" : "err");
        if (!r.ok) e.target.checked = !want; else loadBoostInfo().then(() => last && Auspex.update(last)); }
      catch (err) { e.target.checked = !want; }
    });
  }
  const pids = () => $$("[data-bo]:checked").map(c => +c.dataset.bo);
  if (await go !== "go") return;
  const sel = pids(), purge = !!($("#bo-purge") && $("#bo-purge").checked);
  if (!sel.length && !purge) { toast("Coche au moins une appli ou la purge.", "err"); return; }
  toast("Libération en cours…", "ok", 3000);
  let r; try { r = await post("/api/boost", { pids: sel, purge, confirm: "FLUIDE" }); } catch (e) { return; }
  if (!r.ok) { toast(esc(r.msg), "err"); return; }
  const gain = Math.max(0, r.freed);
  modal("Résultat", `<div class="bo-res">
      <div>Mémoire libre en plus<b>${fmtBytes(gain)}</b></div>
      <div>Pression avant<b>${nf(r.pressure_before)} %</b></div>
      <div>Pression après<b>${nf(r.pressure_after)} %</b></div></div>
      <p>${r.closed.length ? `Fermée(s) : ${r.closed.map(esc).join(", ")}.` : "Aucune appli fermée."}
      ${r.refused.length ? ` ${r.refused.length} refusée(s) (déjà fermée ou protégée).` : ""}
      ${r.purged === true ? " Cache disque vidé." : typeof r.purged === "string" ? " Purge : " + esc(r.purged) : ""}</p>
      <p class="hint">La pression mémoire de macOS se met à jour en quelques secondes : regarde le widget Fluidité de l'accueil.</p>`,
    [{ label: "OK", value: true, cls: "primary" }]);
}

// ---------------------------------------------------------------- réglages
const TH_LABELS = { cpu_temp: ["Température processeur", "°C"], gpu_temp: ["Température GPU", "°C"], ssd_temp: ["Température SSD", "°C"],
  disk_used_pct: ["SSD rempli", "%"], swap_gb: ["Swap", "Go"], inet_ms: ["Latence Internet", "ms"], net_loss_pct: ["Pertes Internet", "%"] };
let setSrv = null, setDraft = null;
function saveLook() { localStorage.setItem("auspex-look", JSON.stringify(LOOK)); applyLook(); readColors(); dirty = true; if (typeof kick === "function") kick(); }
function markSeg(seg, v) { $$("button", seg).forEach(b => b.classList.toggle("on", b.dataset.v === String(v))); }
$("#set-accent").innerHTML = `<button data-ac="system" class="sw-system" title="${esc(ACCENT_NAMES.system)}" aria-label="Accent : ${esc(ACCENT_NAMES.system)}"></button>` +
  Object.entries(ACCENTS).map(([k, [l]]) =>
  `<button data-ac="${k}" title="${esc(ACCENT_NAMES[k])}" aria-label="Accent : ${esc(ACCENT_NAMES[k])}" style="--c:${l}"></button>`).join("");
$("#set-accent").insertAdjacentHTML("beforeend", `<label class="sw-custom" title="Couleur personnalisée"><input type="color" id="set-accent-custom" aria-label="Couleur d'accent personnalisée"></label>`);
$$("#set-accent button").forEach(b => b.addEventListener("click", () => { LOOK.accent = b.dataset.ac; saveLook(); paintLook(); }));
$("#set-accent-custom").addEventListener("input", e => { LOOK.accent = "custom"; LOOK.accentHex = e.target.value.toUpperCase(); saveLook(); paintLook(); });

// ---------------------------------------------------------------- thèmes partageables (fichier .json)
function themeFile(name) {
  const look = { ...LOOK }; delete look.lang;   // la langue reste un choix personnel
  return JSON.stringify({ auspex_theme: 1, name, look }, null, 2);
}
$("#theme-export").addEventListener("click", async () => {
  const name = (($("#theme-name").value || "").trim().replace(/[^\p{L}\p{N} _.-]/gu, "").slice(0, 40)) || "Mon thème Auspex";
  const json = themeFile(name);
  if (IN_APP) {
    const ok = await appPrefs("exportTheme", json, name);
    if (ok) toast("Thème enregistré.");
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([json], { type: "application/json" })); link.download = name + ".json";
  document.body.appendChild(link); link.click(); link.parentNode.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
function importTheme(text) {
  let o; try { o = JSON.parse(text); } catch (e) { toast("Ce fichier n'est pas un thème Auspex lisible.", "err"); return; }
  if (!o || o.auspex_theme !== 1 || typeof o.look !== "object") { toast("Ce fichier n'est pas un thème Auspex.", "err"); return; }
  const lang = LOOK.lang;
  LOOK = { ...cleanLook(o.look), lang };
  saveLook(); paintLook(); appPrefs("set", "theme", LOOK.theme); appPrefs("set", "zoom", +LOOK.zoom);
  toast(`Thème « ${esc(String(o.name || "sans nom").slice(0, 40))} » appliqué.`);
}
$("#theme-import").addEventListener("click", async () => {
  if (IN_APP) { const text = await appPrefs("importTheme"); if (typeof text === "string") importTheme(text); return; }
  $("#theme-file").click();
});
$("#theme-file").addEventListener("change", async e => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  if (f.size > 65536) { toast("Fichier trop gros pour un thème.", "err"); return; }
  importTheme(await f.text());
});
function paintLook() {
  $$("[data-pref]").forEach(el => {
    const k = el.dataset.pref;
    if (el.classList.contains("seg")) markSeg(el, LOOK[k]); else el.checked = !!LOOK[k];
  });
  $$("#set-accent button").forEach(b => b.classList.toggle("on", b.dataset.ac === LOOK.accent));
  $(".sw-custom").classList.toggle("on", LOOK.accent === "custom"); $("#set-accent-custom").value = LOOK.accentHex.toLowerCase();
  $(".sw-custom").style.setProperty("--c", LOOK.accentHex);
}
$$(".seg[data-pref]").forEach(seg => $$("button", seg).forEach(b => b.addEventListener("click", () => {
  LOOK[seg.dataset.pref] = b.dataset.v; saveLook(); paintLook();
  if (seg.dataset.pref === "theme") appPrefs("set", "theme", b.dataset.v);
  if (seg.dataset.pref === "zoom") appPrefs("set", "zoom", +b.dataset.v);
  if (seg.dataset.pref === "lang") { appPrefs("set", "lang", b.dataset.v); setTimeout(() => location.reload(), 300); }
})));
$$("input[data-pref]").forEach(i => i.addEventListener("change", () => { LOOK[i.dataset.pref] = i.checked; saveLook(); }));

async function loadSettings() {
  paintLook();
  try { setSrv = await getJSON("/api/settings"); } catch (e) { return; }
  setDraft = JSON.parse(JSON.stringify(setSrv.values));
  $("#set-ver").txt = `Auspex ${setSrv.version} · réglages de l'apparence gardés sur ce Mac, les autres dans ~/Library/Application Support/Auspex.`;
  paintSrv();
  const st = await appPrefs("get");
  if (st) $$("[data-app-pref]").forEach(i => { i.checked = !!st[i.dataset.appPref]; });
}
function paintSrv() {
  $$(".seg[data-srv]").forEach(seg => markSeg(seg, setDraft[seg.dataset.srv]));
  $("#set-th").innerHTML = `<div class="th-row th-head"><span></span><span>attention</span><span>critique</span></div>` +
    Object.entries(TH_LABELS).map(([k, [lab, u]]) => { const v = setDraft.thresholds[k] || ["", ""];
      return `<div class="th-row"><span>${esc(lab)} (${u})</span>
        <input type="number" step="any" class="warn" data-th="${k}" data-i="0" value="${v[0]}" aria-label="${esc(lab)} attention">
        <input type="number" step="any" class="crit" data-th="${k}" data-i="1" value="${v[1]}" aria-label="${esc(lab)} critique"></div>`; }).join("");
  $$("[data-th]").forEach(i => i.addEventListener("input", () => {
    const v = parseFloat(i.value.replace(",", "."));
    if (!isNaN(v)) { setDraft.thresholds[i.dataset.th][+i.dataset.i] = v; srvChanged(); }
  }));
  srvChanged();
}
function srvChanged() { $("#set-bar").hidden = !setSrv || JSON.stringify(setDraft) === JSON.stringify(setSrv.values); }
$$(".seg[data-srv]").forEach(seg => $$("button", seg).forEach(b => b.addEventListener("click", () => {
  const k = seg.dataset.srv; setDraft[k] = /^\d+$/.test(b.dataset.v) ? +b.dataset.v : b.dataset.v; markSeg(seg, setDraft[k]); srvChanged();
})));
$("#set-cancel").addEventListener("click", () => { setDraft = JSON.parse(JSON.stringify(setSrv.values)); paintSrv(); });
$("#set-save").addEventListener("click", async () => {
  for (const [k, [lab]] of Object.entries(TH_LABELS)) {
    const [a, b] = setDraft.thresholds[k] || [], [lo, hi] = setSrv.bounds[k];
    if (!(a >= lo && b <= hi && a < b)) { toast(`${esc(lab)} : seuils entre ${lo} et ${hi}, « attention » plus bas que « critique ».`, "err", 7000); return; }
  }
  let r; try { r = await post("/api/settings", { values: setDraft, restart: setSrv.app_mode }); } catch (e) { return; }
  $("#set-bar").hidden = true;
  toast(r.restarting ? "Réglages enregistrés. Les mesures redémarrent…" : "Réglages enregistrés : ils s'appliqueront au prochain lancement d'Auspex.", "ok", 6000);
  if (r.restarting) setTimeout(() => location.reload(), 3500); else loadSettings();
});
$$("[data-app-pref]").forEach(i => i.addEventListener("change", async () => {
  const st = await appPrefs("set", i.dataset.appPref, i.checked);
  if (st) i.checked = !!st[i.dataset.appPref];   // Touch ID refusé : l'interrupteur revient
}));
$("#set-reset").addEventListener("click", async () => {
  const ok = await modal("Tout réinitialiser ?", "<p>Apparence, rafraîchissement, historique, seuils d'alerte et bilan automatique reviennent aux valeurs d'origine. L'historique déjà enregistré et tes fichiers ne sont pas touchés.</p>",
    [{ label: "Annuler", value: false }, { label: "Réinitialiser", value: true, cls: "danger" }]);
  if (!ok) return;
  try { await post("/api/settings", { reset: true, restart: setSrv && setSrv.app_mode }); } catch (e) { return; }
  localStorage.removeItem("auspex-look"); LOOK = { ...LOOK_DEFAULT }; applyLook(); appPrefs("set", "theme", "auto"); appPrefs("set", "zoom", 1);
  toast("Réglages d'origine rétablis.", "ok"); setTimeout(() => location.reload(), 3500);
});

$("#set-update").addEventListener("click", () => appPrefs("checkUpdate"));
if (IN_APP) appPrefs("get").then(st => { if (st && st.version) $("#set-appver").txt = st.version; });

// ---------------------------------------------------------------- raccourcis clavier
const KEY_VIEWS = ["overview", "memory", "storage", "network", "energy", "power", "history", "diag", "checkup"];
$("#set-keys").innerHTML = KEY_VIEWS.map((v, i) => `<kbd>⌘${i + 1}</kbd><span>${esc(TITLES[v])}</span>`).join("")
  + `<kbd>⌘,</kbd><span>Réglages</span><kbd>⌘R</kbd><span>Recharger la page</span><kbd>Échap</kbd><span>Fermer une fenêtre de dialogue</span>`;
document.addEventListener("keydown", e => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
  if (/^[1-9]$/.test(e.key)) { e.preventDefault(); location.hash = KEY_VIEWS[+e.key - 1]; }
  else if (e.key === "," && !IN_APP) { e.preventDefault(); location.hash = "settings"; }   // dans l'app : menu Auspex → Réglages
});

// ---------------------------------------------------------------- test de débit
$("#speed-btn").addEventListener("click", async () => {
  const b = $("#speed-btn"), out = $("#speed-val"); b.disabled = true; b.txt = "Mesure…";
  let fake = 0; const spin = setInterval(() => { out.txt = nf(fake = (fake + 37) % 900); }, 60);
  try {
    const r = await post("/api/speedtest");
    clearInterval(spin);
    if (r.ok) { out.txt = nf(r.mbps, 0); toast(`Débit : ${nf(r.mbps, 1)} Mbit/s (${nf(r.mb, 0)} Mo en ${nf(r.seconds, 1)} s, réponse en ${r.ttfb_ms} ms)`); }
    else { out.txt = "—"; toast(esc(r.msg), "err"); }
  } catch (e) { clearInterval(spin); out.txt = "—"; }
  b.disabled = false; b.txt = "Relancer le test";
});

// ---------------------------------------------------------------- arrêt
if (IN_APP) $("#quit-auspex").txt = "Quitter Auspex";
$("#quit-auspex").addEventListener("click", async () => {
  if (IN_APP) { window.webkit.messageHandlers.auspex.postMessage("quit"); return; }   // l'app arrête aussi le serveur
  const ok = await modal("Arrêter Auspex ?", "<p>Le serveur et macmon s'arrêtent. Relance Auspex depuis son icône pour le rouvrir.</p>",
    [{ label: "Annuler", value: false }, { label: "Arrêter", value: true, cls: "primary" }]);
  if (!ok) return;
  await post("/api/shutdown").catch(() => {});
  es && es.close(); $("#live").cn = "live bad"; $("#live span").txt = "Auspex arrêté";
  toast("Auspex est arrêté. Tu peux fermer cette fenêtre.");
});

// ---------------------------------------------------------------- tableau de bord modulaire (dash.js + web/widgets/)
Auspex.start({
  reduced: () => REDUCED, kick, colors: () => C, history: k => H[k], last: () => last,
  chart: (canvas, series, opts) => chart(canvas, series, opts),
  fmt: { nf, bytes: fmtBytes, rate: fmtRate, W: fmtW, min: fmtMin, GB: U.G }, esc,
  getJSON, post, toast, modal, closeModal: () => { if (!$("#modal").hidden) $("#modal-btns .ghost, #modal-btns button")?.click(); },
  openBoost, boostInfo: () => boostInfo, lang: LANG,
}, $("#dash"));

show(location.hash.slice(1) || "overview");

// ---------------------------------------------------------------- mémoire : onglets, applis dans le temps, écritures SSD
// Un bouton dans le titre d'un bloc repliable ne doit pas le replier.
$$("details.fold > summary button").forEach(b => b.addEventListener("click", e => e.preventDefault()));

var tabsList = [];
async function loadTabs() {
  const btn = $("#tabs-load");
  btn.disabled = true; btn.txt = T("Lecture…", "Reading…");
  try {
    tabsList = await (await fetch("/api/tabs")).json();
    renderTabs();
  } catch (e) { $("#tabs").innerHTML = `<p class="empty">${T("Lecture impossible.", "Could not read.")}</p>`; }
  btn.disabled = false; btn.txt = T("Actualiser", "Refresh");
}
function renderTabs() {
  const apps = (lastApps && lastApps.apps) || [];
  const groups = {};
  for (const t of tabsList) (groups[t.browser] ||= []).push(t);
  const names = Object.keys(groups);
  if (!names.length) { $("#tabs").innerHTML = `<p class="empty">${T("Aucun navigateur ouvert (Safari ou Chrome).", "No browser open (Safari or Chrome).")}</p>`; return; }
  $("#tabs").innerHTML = names.map(b => {
    const err = groups[b].find(t => t.error);
    const list = groups[b].filter(t => !t.error);
    const app = apps.find(a => a.name === b);
    const mem = app ? T(`${fmtBytes(app.rss)} en tout, dont ${fmtBytes(app.web_rss || 0)} pour les pages`, `${fmtBytes(app.rss)} in total, ${fmtBytes(app.web_rss || 0)} of it for pages`) : "";
    const per = app && list.length && app.web_rss ? T(` · environ ${fmtBytes(app.web_rss / list.length)} par onglet`, ` · about ${fmtBytes(app.web_rss / list.length)} per tab`) : "";
    return `<div class="tab-group"><h3><span>${esc(b)} · ${T(`${list.length} onglet${list.length > 1 ? "s" : ""}`, `${list.length} tab${list.length > 1 ? "s" : ""}`)}</span><span>${mem}${per}</span></h3>
      ${err ? `<p class="hint">${T("macOS a refusé la lecture. Autorise Auspex dans Réglages Système → Confidentialité → Automatisation.", "macOS refused. Allow Auspex in System Settings → Privacy → Automation.")}</p>` : ""}
      ${list.map((t, i) => `<div class="tabrow"><span>${esc(t.title || t.url || "—")}<small>${esc(String(t.url || "").replace(/^https?:\/\//, "").slice(0, 90))}</small></span>
        <button class="ghost small" data-tab="${esc(b)}|${i}">${T("Fermer l'onglet", "Close tab")}</button></div>`).join("")}</div>`;
  }).join("") + `<p class="hint">${T("macOS ne donne pas la mémoire de chaque onglet séparément : le chiffre par onglet est une moyenne. Les sites avec vidéo, cartes ou messagerie pèsent en général le plus.", "macOS does not report memory per tab: the per-tab figure is an average. Sites with video, maps or chat usually weigh the most.")}</p>`;
  $$("[data-tab]").forEach(btn => btn.addEventListener("click", async () => {
    const [b, i] = btn.dataset.tab.split("|");
    const t = groups[b].filter(x => !x.error)[+i];
    if (!t) return;
    btn.disabled = true;
    const r = await post("/api/tabs/close", { browser: b, w: t.w, t: t.t, url: t.url, title: t.title });
    toast(esc(r.msg), r.ok ? "ok" : "err");
    loadTabs();
  }));
}
$("#tabs-load").addEventListener("click", loadTabs);

var amH = 24, amData = null;
async function loadAppMem() {
  try { amData = await (await fetch("/api/appmem")).json(); } catch (e) { return; }
  renderAppMem(); renderWrites();
}
function renderAppMem() {
  const e = amH === 24 ? amData.day : amData.week;
  const max = Math.max(1, ...e.items.map(i => i.max));
  $("#appmem").innerHTML = e.items.length ? e.items.map(i => `<div class="ebar"><span title="${esc(i.name)}">${esc(i.name)}</span>
      <div class="bar"><i style="width:${100 * i.avg / max}%"></i></div><b>${fmtBytes(i.avg)}</b></div>
      <p class="hint am-sub">${T(`pointe ${fmtBytes(i.max)} · ouverte ${i.seen_pct} % du temps`, `peak ${fmtBytes(i.max)} · open ${i.seen_pct}% of the time`)}</p>`).join("")
      + `<p class="hint">${T(`Moyenne sur ${e.samples} relevé${e.samples > 1 ? "s" : ""} (un toutes les 5 minutes). Une appli tout en haut chaque jour, avec une pointe bien plus haute que sa moyenne, est à surveiller.`, `Average over ${e.samples} reading${e.samples > 1 ? "s" : ""} (one every 5 minutes). An app at the top every day, with a peak far above its average, is worth watching.`)}</p>`
    : `<p class="empty">${T("Premier relevé dans quelques minutes : Auspex vient de commencer à noter qui prend la mémoire.", "First reading in a few minutes: Auspex just started recording who uses memory.")}</p>`;
}
$$("#am-seg button").forEach(b => b.addEventListener("click", () => {
  amH = +b.dataset.h; $$("#am-seg button").forEach(x => x.classList.toggle("on", x === b)); if (amData) renderAppMem();
}));
function upFor(s) { const h = Math.floor(s / 3600); return h >= 48 ? T(`${Math.floor(h / 24)} jours`, `${Math.floor(h / 24)} days`) : `${h} h ${String(Math.floor(s / 60) % 60).padStart(2, "0")}`; }
function renderWrites() {
  const inv = last && last.inv || {}, io = inv.disk_io, sb = (inv.mem || {}).since_boot || {};
  const days = (amData && amData.writes) || [];
  const up = inv.boot ? Date.now() / 1000 - inv.boot : null;
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const today = days.find(d => d.day === iso(new Date()));
  const full = days.filter(d => d !== today).slice(0, 7);
  const avg = full.length ? full.reduce((t, d) => t + d.ssd, 0) / full.length : null;
  $("#wr-head").txt = up ? T(`depuis le démarrage il y a ${upFor(up)}`, `since startup ${upFor(up)} ago`) : "";
  $("#wr-kpis").htmlIf = `
    <div><span>${T("Écrit depuis le démarrage", "Written since startup")}</span><b>${io ? fmtBytes(io.written) : "—"}</b><small>${io ? T(`lu : ${fmtBytes(io.read)}`, `read: ${fmtBytes(io.read)}`) : ""}</small></div>
    <div><span>${T("Dont mémoire (swap)", "Of which memory (swap)")}</span><b>${sb.swapout != null ? fmtBytes(sb.swapout) : "—"}</b><small>${io && sb.swapout != null && io.written ? T(`${nf(100 * sb.swapout / io.written)} % des écritures`, `${nf(100 * sb.swapout / io.written)}% of writes`) : ""}</small></div>
    <div><span>${T("Par jour en moyenne", "Per day on average")}</span><b>${avg != null ? fmtBytes(avg) : today ? fmtBytes(today.ssd) : "—"}</b><small>${avg != null ? T(`sur ${full.length} jour${full.length > 1 ? "s" : ""}, soit ${fmtBytes(avg * 365)} par an`, `over ${full.length} day${full.length > 1 ? "s" : ""}, ${fmtBytes(avg * 365)} a year`) : T("aujourd'hui pour l'instant", "today so far")}</small></div>`;
  const show = days.slice(0, 30).reverse(), mx = Math.max(1, ...show.map(d => d.ssd));
  $("#wr-days").htmlIf = show.length > 1 ? show.map(d => `<div title="${esc(d.day)} : ${fmtBytes(d.ssd)}${d.swap ? " · swap " + fmtBytes(d.swap) : ""}">
      <i style="height:${100 * Math.max(0, d.ssd - d.swap) / mx}%"></i><i class="sw" style="height:${100 * Math.min(d.swap, d.ssd) / mx}%"></i></div>`).join("") : "";
}

// ---------------------------------------------------------------- processeur cœur par cœur (comme Stats / iStat Menus)
var coreEls = null;
function renderCores(s) {
  const tiers = (s.cpu && s.cpu.tiers) || [], g = s.gpu || {};
  if (!tiers.length) return;
  const sig = tiers.map(t => t.label + t.cores.length).join("") + (g.usage != null ? "G" : "");
  if (!coreEls || coreEls.sig !== sig) {
    const name = l => l === "E" ? T("Cœurs économes", "Efficiency cores") : l === "P" ? T("Cœurs performants", "Performance cores") : l;
    const col = (id) => `<div class="core" id="${id}"><div class="core-bar"><i></i></div><b></b><small></small></div>`;
    $("#cores").innerHTML = tiers.map((t, ti) => `<div class="core-group"><h3>${name(t.label)}<span id="core-t${ti}"></span></h3>
        <div class="core-row">${t.cores.map((c, ci) => col(`core-${ti}-${ci}`)).join("")}</div></div>`).join("")
      + (g.usage != null ? `<div class="core-group"><h3>${T("Puce graphique", "Graphics")}<span id="core-gt"></span></h3><div class="core-row">${col("core-gpu")}</div></div>` : "");
    coreEls = { sig, cells: {} };
    $$("#cores .core").forEach(el => { coreEls.cells[el.id] = { i: el.querySelector("i"), b: el.querySelector("b"), sm: el.querySelector("small") }; });
  }
  const ghz = f => f ? (f >= 1000 ? `${nf(f / 1000, 1)} GHz` : `${Math.round(f)} MHz`) : "";
  const set = (id, u, f) => {
    const c = coreEls.cells[id]; if (!c) return;
    const p = Math.round(100 * (u || 0));
    c.i.style.height = p + "%";
    c.i.cn = p >= 85 ? "hot" : p >= 50 ? "mid" : "";
    c.b.txt = p + " %"; c.sm.txt = ghz(f);
  };
  tiers.forEach((t, ti) => {
    t.cores.forEach((c, ci) => set(`core-${ti}-${ci}`, c.u, c.f));
    const e = $("#core-t" + ti); if (e) e.txt = T(`${Math.round(100 * t.usage)} % · jusqu'à ${ghz(t.fmax)}`, `${Math.round(100 * t.usage)}% · up to ${ghz(t.fmax)}`);
  });
  if (g.usage != null) { set("core-gpu", g.usage, g.freq); const e = $("#core-gt"); if (e) e.txt = T(`jusqu'à ${ghz(g.fmax)}`, `up to ${ghz(g.fmax)}`); }
}

// ---------------------------------------------------------------- réseau par appli
var naTimer;
const naRate = b => b < 1 ? "—" : b < 1e6 ? `${nf(b / 1e3, b < 1e4 ? 1 : 0)} Ko/s` : `${nf(b / 1e6, 1)} Mo/s`;
async function loadNetApps() {
  clearTimeout(naTimer);
  if (view !== "network") return;
  if (!document.hidden) {
    try {
      const r = await (await fetch("/api/netapps")).json();
      const max = Math.max(1, ...r.apps.map(a => a.in_bps + a.out_bps));
      $("#netapps").htmlIf = r.apps.length ? r.apps.map(a => `<div class="na-row"><span title="${esc(a.name)}">${esc(a.name)}
          <i class="na-bar" style="width:${r.ready ? 100 * (a.in_bps + a.out_bps) / max : 0}%"></i></span>
          <b>${r.ready ? naRate(a.in_bps) : "…"}</b><b>${r.ready ? naRate(a.out_bps) : "…"}</b><small>${fmtBytes(a.in)} / ${fmtBytes(a.out)}</small></div>`).join("")
        : `<p class="empty">${T("Rien ne passe sur le réseau.", "Nothing is using the network.")}</p>`;
      $("#na-total").txt = r.in != null ? T(`reçu ${fmtBytes(r.in)} · envoyé ${fmtBytes(r.out)}`, `received ${fmtBytes(r.in)} · sent ${fmtBytes(r.out)}`) : "—";
      $("#na-ip").txt = r.ip ? `${r.ip} (${r.iface})` : "—";
      $("#na-dns").txt = r.dns && r.dns.length ? r.dns.join(" · ") : "—";
    } catch (e) { /* le prochain passage réessaie */ }
  }
  naTimer = setTimeout(loadNetApps, 3000);
}

// ---------------------------------------------------------------- explorer un dossier (comme DaisyDisk)
var fmStack = [];
async function openFolder(path, push = true) {
  const box = $("#fmap-drill");
  box.hidden = false; $("#fmap").hidden = true;
  box.innerHTML = `<p class="empty">${T("Mesure du dossier…", "Measuring folder…")}</p>`;
  let r;
  try { r = await (await fetch("/api/folder?path=" + encodeURIComponent(path))).json(); } catch (e) { r = { ok: false, msg: T("Lecture impossible.", "Could not read.") }; }
  if (push) fmStack.push(path);
  const back = `<button class="ghost small" id="fm-back">${fmStack.length > 1 ? T("← Dossier parent", "← Parent folder") : T("← Tous les dossiers", "← All folders")}</button>`;
  if (!r.ok) { box.innerHTML = `<div class="fm-bar">${back}</div><p class="empty">${esc(r.msg)}</p>`; }
  else {
    const max = Math.max(1, ...r.items.map(i => i.size));
    box.innerHTML = `<div class="fm-bar">${back}<b>${esc(r.path)}</b></div>`
      + r.items.map((i, k) => `<div class="fmap-row${i.dir ? " fm-dir" : ""}" ${i.dir ? `data-fm="${k}"` : ""}>
          <span>${i.dir ? "▸ " : ""}${esc(i.name)}</span><div class="bar"><i style="width:${100 * i.size / max}%"></i></div>
          <b>${fmtBytes(i.size)} <button class="linkbtn" data-fmr="${k}">${T("Afficher", "Show")}</button></b></div>`).join("")
      + (r.rest_n ? `<p class="hint">${T(`Et ${r.rest_n} autres éléments : ${fmtBytes(r.rest)}`, `And ${r.rest_n} more items: ${fmtBytes(r.rest)}`)}</p>` : "")
      + (r.partial ? `<p class="hint">${T("Dossier très gros : mesure arrêtée après 20 s, les tailles sont un minimum.", "Very large folder: measuring stopped after 20 s, sizes are a minimum.")}</p>` : "")
      + `<p class="hint">${T("Lecture seule. « Afficher » ouvre l'élément dans le Finder : c'est toi qui décides quoi en faire.", "Read only. “Show” opens the item in Finder: you decide what to do with it.")}</p>`;
    $$("[data-fm]", box).forEach(el => el.addEventListener("click", e => {
      if (e.target.closest("button")) return;
      openFolder(r.path + "/" + r.items[+el.dataset.fm].name);
    }));
    $$("[data-fmr]", box).forEach(b => b.addEventListener("click", () => post("/api/folder/reveal", { path: r.path + "/" + r.items[+b.dataset.fmr].name })));
  }
  $("#fm-back").addEventListener("click", () => {
    fmStack.pop();
    if (fmStack.length) openFolder(fmStack[fmStack.length - 1], false);
    else { box.hidden = true; $("#fmap").hidden = false; }
  });
}
$("#fm-mode").addEventListener("click", e => {
  const b = e.target.closest("[data-m]"); if (!b) return;
  $$("#fm-mode button").forEach(x => x.classList.toggle("on", x === b));
  const sun = b.dataset.m === "sun";
  $("#sun-wrap").hidden = !sun; $("#fmap").hidden = sun; if (sun) $("#fmap-drill").hidden = true;
  if (sun) { sunStack = []; sunRoot(); }
});
$("#fmap").addEventListener("click", e => {
  const row = e.target.closest("[data-fpath]");
  if (row) { fmStack = []; openFolder(row.dataset.fpath); }
});

// ---------------------------------------------------------------- veille : qui l'empêche, ce que coûtent les nuits
async function loadSleep() {
  let r;
  try { r = await getJSON("/api/sleep"); } catch (e) { $("#sl-nights").innerHTML = `<p class="empty">${T("Journal de veille illisible.", "Sleep log unreadable.")}</p>`; return; }
  const b = r.blockers || [];
  $("#sl-block").innerHTML = b.length
    ? `<h3 class="sub">${T("Empêchent la veille en ce moment", "Preventing sleep right now")}</h3>` + b.map(x => `<div class="ev"><i class="dot warn"></i>
        <span>${esc(x.proc)}<small>${x.what === "écran" ? T("garde l'écran allumé", "keeps the screen on") : T("empêche le Mac de dormir", "keeps the Mac awake")} · ${esc(x.reason)}</small></span><time>${T("depuis", "for")} ${esc(x.since)}</time></div>`).join("")
    : `<p class="hint">${T("Aucune appli n'empêche la veille en ce moment.", "No app is preventing sleep right now.")}</p>`;
  const rep = r.report || {}, ss = rep.sessions || [];
  const lost = ss.reduce((t, x) => t + x.lost, 0), hrs = ss.reduce((t, x) => t + x.hours, 0);
  $("#sl-nights").innerHTML = ss.length
    ? `<div class="kpis3">
        <div><span>${T("Veilles sur batterie", "Sleeps on battery")}</span><b>${ss.length}</b><small>${T(`${nf(hrs, 0)} h en tout`, `${nf(hrs, 0)} h in total`)}</small></div>
        <div><span>${T("Batterie perdue en veille", "Battery lost while asleep")}</span><b>${nf(hrs ? lost / hrs : 0, 1)} %/h</b><small>${T(`soit ${nf(8 * (hrs ? lost / hrs : 0), 0)} % pour une nuit de 8 h`, `${nf(8 * (hrs ? lost / hrs : 0), 0)}% for an 8-hour night`)}</small></div>
        <div><span>${T("Réveils discrets", "Quiet wake-ups")}</span><b>${rep.dark}</b><small>${T(`en ${rep.days} jours`, `in ${rep.days} days`)}</small></div></div>`
      + ss.slice().reverse().map(x => `<div class="ev"><i class="dot ${x.lost >= 5 ? "warn" : "ok"}"></i><span>${esc(fdt(x.start))}<small>${T(`${nf(x.hours, 1)} h de veille · ${x.dark} réveils discrets`, `${nf(x.hours, 1)} h asleep · ${x.dark} quiet wake-ups`)}</small></span><time>${x.lost > 0 ? "−" : ""}${x.lost} %</time></div>`).join("")
    : `<p class="empty">${T("Aucune veille d'au moins une heure sur batterie ces 7 derniers jours.", "No sleep of an hour or more on battery in the last 7 days.")}</p>`;
}


// ================================================================ ajouts du 13/12 : entretien complet
document.addEventListener("click", e => {
  const b = e.target.closest("[data-open]");
  if (b) post("/api/open-settings", { pane: b.dataset.open }).catch(() => {});
});

// ---- nom réel des ports (choisi une fois, gardé sur ce Mac)
function portNames() { try { return JSON.parse(localStorage.getItem("auspex.portNames") || "{}"); } catch (e) { return {}; } }
function portLabel(id) {
  const v = portNames()[id];
  return v === "back" ? T("Port du fond", "Back port") : v === "front" ? T("Port de devant", "Front port") : T(`Port ${id}`, `Port ${id}`);
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-pname]"); if (!b) return;
  const n = portNames(); n[b.dataset.pname] = b.dataset.v;
  // deux ports seulement : l'autre est forcément l'opposé
  const other = b.dataset.pname === "1" ? "2" : b.dataset.pname === "2" ? "1" : null;
  if (other && !n[other]) n[other] = b.dataset.v === "back" ? "front" : "back";
  localStorage.setItem("auspex.portNames", JSON.stringify(n));
  toast(T("C'est noté : les ports portent maintenant leur vrai nom.", "Saved: ports now show their real names."), "ok");
  if (last) renderPower(last);
});
var PHONES = { "iPhone16,2": "iPhone 15 Pro Max", "iPhone16,1": "iPhone 15 Pro", "iPhone15,4": "iPhone 15", "iPhone15,5": "iPhone 15 Plus",
  "iPhone17,1": "iPhone 16 Pro", "iPhone17,2": "iPhone 16 Pro Max", "iPhone17,3": "iPhone 16", "iPhone17,4": "iPhone 16 Plus",
  "iPhone15,2": "iPhone 14 Pro", "iPhone15,3": "iPhone 14 Pro Max", "iPhone14,7": "iPhone 14", "iPhone14,8": "iPhone 14 Plus" };
function phoneModel(p) { return PHONES[p] || p; }

// ---- A. mises à jour des applis
async function loadUpdates(force) {
  if (!force && $("#upd").dataset.ts && Date.now() - +$("#upd").dataset.ts < 600000) return;
  $("#upd").innerHTML = `<p class="empty">${T("Vérification auprès des éditeurs…", "Checking with publishers…")}</p>`;
  let r; try { r = await getJSON("/api/updates" + (force ? "?force=1" : "")); } catch (e) { $("#upd").innerHTML = `<p class="empty">${T("Vérification impossible.", "Check failed.")}</p>`; return; }
  $("#upd").dataset.ts = Date.now();
  const SRC = { appstore: T("par l'App Store", "via the App Store"), self: T("se met à jour toute seule", "updates itself"),
                unreachable: T("site de l'éditeur injoignable", "publisher unreachable") };
  const ups = r.apps.filter(a => a.update), rest = r.apps.filter(a => !a.update);
  $("#upd").innerHTML = (ups.length ? ups.map(a => `<div class="upd-row up"><b>${esc(a.name)}</b>
      <span>${esc(a.installed)} → <b>${esc(a.latest)}</b></span><button class="primary small" data-upd="${esc(a.bid)}">${T("Mettre à jour", "Update")}</button></div>`).join("")
      : `<p class="ok-line">${T("Tout est à jour parmi les applis que l'on peut vérifier.", "Everything checkable is up to date.")}</p>`)
    + `<details class="upd-more"><summary>${T(`Les ${rest.length} autres applis`, `The ${rest.length} other apps`)}</summary>`
    + rest.map(a => `<div class="upd-row"><span>${esc(a.name)}</span><span>${esc(a.installed || "—")}</span>
        <small>${a.source === "sparkle" ? T("à jour", "up to date") : SRC[a.source] || ""}</small></div>`).join("") + `</details>`;
  $$("[data-upd]", $("#upd")).forEach(b => b.addEventListener("click", async () => {
    const x = await post("/api/updates/open", { bid: b.dataset.upd }).catch(() => null);
    toast(x && x.ok ? T("Appli ouverte : accepte sa mise à jour (souvent menu de l'appli → Rechercher les mises à jour).", "App opened: accept its update (often app menu → Check for Updates).")
                    : T("Impossible d'ouvrir l'appli.", "Could not open the app."), x && x.ok ? "ok" : "err", 8000);
  }));
}
$("#upd-refresh").addEventListener("click", () => loadUpdates(true));

// ---- B. restes d'applis supprimées
var leftSel = new Set(), leftData = null;
async function loadLeftovers(force) {
  if (!force && leftData) return;
  $("#left").innerHTML = `<p class="empty">${T("Recherche…", "Searching…")}</p>`;
  try { leftData = await getJSON("/api/leftovers"); } catch (e) { $("#left").innerHTML = `<p class="empty">${T("Recherche impossible.", "Search failed.")}</p>`; return; }
  leftSel.clear(); renderLeftovers();
}
function renderLeftovers() {
  const g = leftData.groups;
  $("#left").innerHTML = g.length ? g.map((x, k) => `<details class="left-g"><summary>
      <label><input type="checkbox" data-lg="${k}"> <b>${esc(x.name)}</b> <small>${esc(x.bid)}</small></label>
      <span>${fmtBytes(x.size)}</span></summary>
      ${x.items.map(i => `<div class="left-i"><label><input type="checkbox" data-li="${esc(i.id)}"> ${esc(i.where)}</label><small>${esc(i.path)}</small><span>${fmtBytes(i.size)}</span></div>`).join("")}
    </details>`).join("") + `<p class="hint">${T(`${g.length} appli${g.length > 1 ? "s" : ""} disparue${g.length > 1 ? "s" : ""}, ${fmtBytes(leftData.total)} au total.`, `${g.length} removed app${g.length > 1 ? "s" : ""}, ${fmtBytes(leftData.total)} in all.`)}</p>`
    : `<p class="ok-line">${T("Aucun reste trouvé : ta bibliothèque est propre.", "No leftovers found: your library is clean.")}</p>`;
  const sync = () => {
    $("#left-trash").disabled = !leftSel.size;
    const size = g.flatMap(x => x.items).filter(i => leftSel.has(i.id)).reduce((t, i) => t + i.size, 0);
    $("#left-trash").txt = leftSel.size ? T(`Mettre à la Corbeille (${fmtBytes(size)})`, `Move to Trash (${fmtBytes(size)})`) : T("Mettre à la Corbeille", "Move to Trash");
  };
  $$("[data-lg]", $("#left")).forEach(cb => cb.addEventListener("change", () => {
    for (const i of g[+cb.dataset.lg].items) { cb.checked ? leftSel.add(i.id) : leftSel.delete(i.id); const c = $(`[data-li="${i.id}"]`); if (c) c.checked = cb.checked; }
    sync();
  }));
  $$("[data-li]", $("#left")).forEach(cb => cb.addEventListener("change", () => { cb.checked ? leftSel.add(cb.dataset.li) : leftSel.delete(cb.dataset.li); sync(); }));
  sync();
}
$("#left-refresh").addEventListener("click", () => loadLeftovers(true));
$("#left-trash").addEventListener("click", async () => {
  const items = leftData.groups.flatMap(x => x.items).filter(i => leftSel.has(i.id));
  const ok = await modal(T(`Mettre ${items.length} élément${items.length > 1 ? "s" : ""} à la Corbeille ?`, `Move ${items.length} item${items.length > 1 ? "s" : ""} to the Trash?`),
    `<ul>${items.slice(0, 15).map(i => `<li>${esc(i.path)} · ${fmtBytes(i.size)}</li>`).join("")}${items.length > 15 ? `<li>…</li>` : ""}</ul>
     <p>${T("Tu peux tout remettre depuis la Corbeille tant qu'elle n'est pas vidée.", "You can put everything back from the Trash until it is emptied.")}</p>`,
    [{ label: T("Annuler", "Cancel"), value: false }, { label: T("Mettre à la Corbeille", "Move to Trash"), value: true, cls: "primary" }]);
  if (!ok) return;
  let r; try { r = await post("/api/leftovers/trash", { ids: [...leftSel] }); } catch (e) { return; }
  toast(r.ok ? T(`${r.done.length} élément(s) mis à la Corbeille.`, `${r.done.length} item(s) moved to the Trash.`) : T("Rien n'a pu être déplacé.", "Nothing could be moved."), r.ok ? "ok" : "err");
  loadLeftovers(true);
});

// ---- D. protection
async function loadProtection(force) {
  let r; try { r = await getJSON("/api/protection" + (force ? "?force=1" : "")); } catch (e) { $("#prot").innerHTML = `<p class="empty">${T("Vérification impossible.", "Check failed.")}</p>`; return; }
  const xp = r.xprotect || {};
  const days = xp.updated ? Math.floor((Date.now() / 1000 - xp.updated) / 86400) : null;
  const SIGN = { ok: T("signé", "signed"), unsigned: T("NON signé", "NOT signed"), invalid: T("signature invalide", "invalid signature"),
                 adhoc: T("signé sans éditeur", "signed, no publisher"), missing: T("programme absent (reste d'une appli supprimée)", "program missing (leftover)") };
  const bad = r.launch.filter(i => i.level !== "ok");
  $("#prot").innerHTML = `
    <div class="kpis3">
      <div><span>${T("Protection intégrée (XProtect)", "Built-in protection (XProtect)")}</span><b>${xp.version ? "v" + esc(xp.version) : "—"}</b>
        <small>${days == null ? "" : days <= 30 ? T(`mise à jour il y a ${days} j`, `updated ${days} d ago`) : T(`pas mise à jour depuis ${days} j`, `not updated for ${days} d`)}</small></div>
      <div><span>${T("Lancés automatiquement", "Launched automatically")}</span><b>${r.launch.length}</b>
        <small>${r.n_bad ? T(`${r.n_bad} suspect${r.n_bad > 1 ? "s" : ""}`, `${r.n_bad} suspicious`) : r.n_warn ? T(`${r.n_warn} à vérifier`, `${r.n_warn} to check`) : T("tous signés par leur éditeur", "all signed by their publisher")}</small></div>
      <div><span>${T("Extensions de navigateur", "Browser extensions")}</span><b>${r.extensions.length}</b>
        <small>${r.extensions.length ? esc(r.extensions.slice(0, 3).map(x => x.name).join(", ")) + (r.extensions.length > 3 ? "…" : "") : T("aucune", "none")}</small></div>
    </div>
    ${bad.map(i => `<div class="prot-row ${i.level}"><i class="dot ${i.level === "bad" ? "bad" : "warn"}"></i>
      <span><b>${esc(i.label)}</b><small>${esc(i.program)}</small></span>
      <span>${esc(SIGN[i.sign.state] || i.sign.state)}${i.odd_place ? T(" · rangé dans un endroit caché", " · stored in a hidden place") : ""}</span></div>`).join("")}
    <details class="upd-more"><summary>${T("Tout voir", "Show all")}</summary>
      ${r.launch.map(i => `<div class="upd-row"><span>${esc(i.label)}</span><span>${esc(i.sign.by || SIGN[i.sign.state] || "")}</span><small>${esc(i.scope)}</small></div>`).join("")}
      ${r.extensions.map(x => `<div class="upd-row"><span>${esc(x.name)}</span><span>${esc(x.browser)}</span><small>${x.perms != null ? T(`${x.perms} autorisation(s)`, `${x.perms} permission(s)`) : ""}</small></div>`).join("")}
    </details>`;
}
$("#prot-refresh").addEventListener("click", () => loadProtection(true));

// ---- F. connexions par appli
async function loadConn() {
  let r; try { r = await getJSON("/api/connections"); } catch (e) { $("#conn").innerHTML = `<p class="empty">${T("Lecture impossible.", "Could not read.")}</p>`; return; }
  $("#conn").innerHTML = r.apps.length ? r.apps.map(a => `<details class="conn-app"><summary><b>${esc(a.name)}</b><span>${T(`${a.n} connexion${a.n > 1 ? "s" : ""}`, `${a.n} connection${a.n > 1 ? "s" : ""}`)}</span></summary>
      ${a.remotes.map(x => `<div class="conn-r"><span>${esc(x.host || x.ip)}</span><small>${esc(x.what || (x.port ? "port " + x.port : ""))}</small><span>${x.n > 1 ? "×" + x.n : ""}</span></div>`).join("")}
      ${a.more ? `<p class="hint">${T(`et ${a.more} autres`, `and ${a.more} more`)}</p>` : ""}</details>`).join("")
    : `<p class="empty">${T("Aucune connexion ouverte en ce moment.", "No open connection right now.")}</p>`;
}
$("#conn-refresh").addEventListener("click", loadConn);

// ---- G. iCloud gardé sur le Mac
async function loadICloud() {
  let r; try { r = await getJSON("/api/icloud"); } catch (e) { return; }
  $("#icl-panel").hidden = !r.available;
  if (!r.available) return;
  $("#icl-head").txt = T(`${fmtBytes(r.local_total)} gardés sur ce Mac`, `${fmtBytes(r.local_total)} kept on this Mac`);
  r.rows = r.rows.filter(x => x.local >= 1024);
  const max = Math.max(1, ...r.rows.map(x => x.local));
  $("#icl").innerHTML = r.rows.length ? r.rows.slice(0, 15).map((x, k) => `<div class="fmap-row"><span>${esc(x.label)}<small>${T(`${x.n_local} fichier(s) sur le Mac · ${x.n_cloud} seulement dans iCloud`, `${x.n_local} file(s) on the Mac · ${x.n_cloud} only in iCloud`)}</small></span>
      <div class="bar"><i style="width:${100 * x.local / max}%"></i></div><b>${fmtBytes(x.local)} ${x.local > 1024 * 1024 ? `<button class="linkbtn" data-icl="${k}">${T("Libérer", "Free up")}</button>` : ""}</b></div>`).join("")
    : `<p class="empty">${T("Rien d'iCloud n'est gardé sur ce Mac.", "Nothing from iCloud is kept on this Mac.")}</p>`;
  $$("[data-icl]", $("#icl")).forEach(b => b.addEventListener("click", async () => {
    const x = r.rows[+b.dataset.icl];
    const ok = await modal(T(`Libérer ${fmtBytes(x.local)} ?`, `Free up ${fmtBytes(x.local)}?`),
      `<p>${T(`« ${esc(x.label)} » reste dans iCloud. Seule la copie gardée sur ce Mac est enlevée ; elle revient quand tu ouvres un fichier.`, `“${esc(x.label)}” stays in iCloud. Only the copy kept on this Mac is removed; it comes back when you open a file.`)}</p>`,
      [{ label: T("Annuler", "Cancel"), value: false }, { label: T("Libérer", "Free up"), value: true, cls: "primary" }]);
    if (!ok) return;
    b.disabled = true;
    let y; try { y = await post("/api/icloud/evict", { path: x.path }); } catch (e) { b.disabled = false; return; }
    toast(y.ok ? T(`${fmtBytes(y.freed)} libérés sur le Mac. ${y.msg}.`, `${fmtBytes(y.freed)} freed on the Mac. ${y.msg}.`) : esc(y.msg || T("Rien n'a été libéré.", "Nothing was freed.")), y.ok ? "ok" : "err", 8000);
    loadICloud();
  }));
}

// ---- C. carte du stockage en anneau (s'ouvre dossier par dossier)
var sunStack = [];
var SUN_COLORS = ["var(--cobalt)", "var(--teal)", "var(--amber)", "var(--gpu)", "var(--red)", "var(--ink-3)"];
function sunRoot() {
  const fm = ((scanData && scanData.map) || []).filter(x => x.size >= 1024 ** 2);
  sunDraw(T("Tes dossiers", "Your folders"), fm.map(x => ({ name: x.label, size: x.size, path: /^(~\/|\/Applications)/.test(x.path) ? x.path : null })));
}
async function sunOpen(path) {
  $("#sun-legend").innerHTML = `<p class="empty">${T("Mesure du dossier…", "Measuring folder…")}</p>`;
  let r; try { r = await getJSON("/api/folder?path=" + encodeURIComponent(path)); } catch (e) { r = { ok: false }; }
  if (!r.ok) { toast(esc(r.msg || T("Lecture impossible.", "Could not read.")), "err"); return sunStack.length ? sunOpen(sunStack[sunStack.length - 1]) : sunRoot(); }
  const items = r.items.map(i => ({ name: i.name, size: i.size, path: i.dir ? r.path + "/" + i.name : null }));
  if (r.rest) items.push({ name: T(`${r.rest_n} autres`, `${r.rest_n} more`), size: r.rest, path: null });
  sunDraw(r.path.split("/").pop(), items);
}
function sunDraw(title, items) {
  const svg = $("#sun"); svg.innerHTML = "";
  const total = items.reduce((t, i) => t + i.size, 0) || 1;
  const big = items.filter(i => i.size / total >= 0.015), small = items.filter(i => i.size / total < 0.015);
  if (small.length) big.push({ name: T(`${small.length} petits éléments`, `${small.length} small items`), size: small.reduce((t, i) => t + i.size, 0), path: null });
  const cx = 160, cy = 160, r0 = 78, r1 = 150;
  let a = -Math.PI / 2;
  const P = (r, ang) => `${cx + r * Math.cos(ang)} ${cy + r * Math.sin(ang)}`;
  big.forEach((it, k) => {
    const da = Math.max(0.004, 2 * Math.PI * it.size / total) - 0.006, b = a + da, large = da > Math.PI ? 1 : 0;
    const path = svgEl("path", { d: `M${P(r1, a)} A${r1} ${r1} 0 ${large} 1 ${P(r1, b)} L${P(r0, b)} A${r0} ${r0} 0 ${large} 0 ${P(r0, a)}Z`,
      class: "sun-seg" + (it.path ? " dir" : ""), style: `fill:${SUN_COLORS[k % SUN_COLORS.length]};opacity:${it.path ? 0.9 : 0.45}` }, svg);
    const t = svgEl("title", {}, path); t.textContent = `${it.name} · ${fmtBytes(it.size)}`;
    if (it.path) path.addEventListener("click", () => { sunStack.push(it.path); sunOpen(it.path); });
    it.k = k; a = b + 0.006;
  });
  const c = svgEl("circle", { cx, cy, r: r0 - 6, class: "sun-center" + (sunStack.length ? " back" : "") }, svg);
  svgEl("text", { x: cx, y: cy - 6, class: "sun-t" }, svg).textContent = title.length > 22 ? title.slice(0, 21) + "…" : title;
  svgEl("text", { x: cx, y: cy + 16, class: "sun-v" }, svg).textContent = fmtBytes(total);
  if (sunStack.length) svgEl("text", { x: cx, y: cy + 36, class: "sun-b" }, svg).textContent = T("← revenir", "← back");
  c.addEventListener("click", () => { if (!sunStack.length) return; sunStack.pop(); sunStack.length ? sunOpen(sunStack[sunStack.length - 1]) : sunRoot(); });
  $("#sun-legend").innerHTML = big.map(it => `<div class="sun-li${it.path ? " dir" : ""}" ${it.path ? `data-sp="${esc(it.path)}"` : ""}>
      <i style="background:${SUN_COLORS[it.k % SUN_COLORS.length]};opacity:${it.path ? 0.9 : 0.45}"></i><span>${it.path ? "▸ " : ""}${esc(it.name)}</span><b>${fmtBytes(it.size)}</b></div>`).join("");
  $$("[data-sp]", $("#sun-legend")).forEach(el => el.addEventListener("click", () => { sunStack.push(el.dataset.sp); sunOpen(el.dataset.sp); }));
}


// ================================================================ entretien de fond (disque, mémoire, coût d'Auspex)
var cleanData = null;
async function loadCare() {
  try { cleanData = await getJSON("/api/clean/preview"); } catch (e) { cleanData = null; }
  $("#clean-total").txt = cleanData ? fmtBytes(cleanData.total) : "—";
  $("#clean-btn").disabled = !(cleanData && cleanData.count);
  $("#clean-btn").txt = cleanData && cleanData.count ? T("Voir et nettoyer", "Review and clean") : T("Rien à nettoyer", "Nothing to clean");
  loadGrowth(); loadSysSpace();
}
async function loadGrowth() {
  let r; try { r = await getJSON("/api/growth"); } catch (e) { return; }
  const box = $("#growth");
  if (r.running) { box.innerHTML = `<p class="empty">${T("Mesure en cours (moins d'une minute)…", "Measuring (under a minute)…")}</p>`; setTimeout(loadGrowth, 5000); return; }
  if (!r.days) { box.innerHTML = `<p class="hint">${T("Pas encore mesuré. La première mesure se fait 15 min après le lancement d'Auspex, puis une fois par jour.", "Not measured yet. First measure 15 min after launch, then daily.")}</p>`; return; }
  const top = r.items.filter(i => i.sub || !r.items.some(j => j.sub && j.path.startsWith(i.path + "/"))).slice(0, 6);
  const grow = r.items.filter(i => (i.per_week || 0) > 100 * 1024 ** 2).slice(0, 6);
  $("#care-head").txt = r.span_days ? T(`comparé à il y a ${r.span_days} j`, `vs ${r.span_days} d ago`) : T("première mesure aujourd'hui", "first measure today");
  box.innerHTML = r.span_days
    ? (grow.length ? grow.map(i => `<div class="grow-row ${i.per_week >= 1024 ** 3 ? "bad" : ""}"><span>${esc(i.label)}<small>${esc(i.path)}</small></span>
        <b>+${fmtBytes(i.per_week)}</b><small>${T("par semaine", "per week")} · ${fmtBytes(i.size)}</small></div>`).join("")
       : `<p class="ok-line">${T("Aucun dossier ne grossit anormalement.", "No folder is growing abnormally.")}</p>`)
    : `<p class="hint">${T("L'évolution s'affichera dès demain. Les plus gros aujourd'hui :", "Growth shows from tomorrow. Biggest today:")}</p>`
      + top.map(i => `<div class="grow-row"><span>${esc(i.label)}</span><b>${fmtBytes(i.size)}</b><small></small></div>`).join("");
}
async function loadSysSpace() {
  let r; try { r = await getJSON("/api/system-space"); } catch (e) { return; }
  const total = r.total || r.volumes.reduce((t, v) => t + v.size, 0);
  const COL = { Data: "var(--cobalt)", Preboot: "var(--amber)", System: "var(--ink-3)", VM: "var(--teal)", Recovery: "var(--gpu)", Update: "var(--line)" };
  const vols = r.volumes.filter(v => v.size > 50 * 1024 ** 2).sort((a, b) => b.size - a.size);
  $("#sysspace").innerHTML = `<div class="sys-bar">${vols.map(v => `<i style="width:${100 * v.size / total}%;background:${COL[v.role] || "var(--ink-3)"}" title="${esc(v.title)} · ${fmtBytes(v.size)}"></i>`).join("")}
      <i class="free" style="width:${100 * (r.free || 0) / total}%"></i></div>`
    + vols.map(v => `<div class="sys-row ${v.abnormal ? "bad" : ""}"><i style="background:${COL[v.role] || "var(--ink-3)"}"></i>
        <span><b>${esc(v.title)}</b><small>${esc(v.note || "")}</small></span><b>${fmtBytes(v.size)}</b></div>`).join("")
    + `<div class="sys-row"><i class="free"></i><span><b>${T("Libre", "Free")}</b></span><b>${fmtBytes(r.free || 0)}</b></div>`
    + (r.inside_data.length ? `<p class="hint">${T("Dans tes données, gérés par macOS : ", "Inside your data, managed by macOS: ")}${r.inside_data.map(x => `${esc(x.label)} ${fmtBytes(x.size)}`).join(" · ")}.</p>` : "")
    + mediaCard(r.media);
}
function mediaCard(m) {
  if (!m) return "";
  const sz = v => v == null ? "?" : fmtBytes(v);
  const hidden = m.photos == null || m.messages == null;
  return `<div class="media-card"><b>${T("Photos et Messages", "Photos and Messages")}</b>
    <div class="sys-row"><i></i><span>Photos</span><b>${sz(m.photos)}</b></div>
    <div class="sys-row"><i></i><span>Messages</span><b>${sz(m.messages)}</b></div>
    ${hidden && m.hidden_max != null ? `<p class="hint">${T("macOS cache leur poids exact : ensemble, au plus ", "macOS hides their exact size: together, at most ")}${fmtBytes(m.hidden_max)}.</p>` : ""}
    <p class="hint">${T("Auspex ne supprime rien dans ces bibliothèques. Photos : Réglages › iCloud › « Optimiser le stockage du Mac » (les originaux restent dans iCloud). Messages : « Revoir les grosses pièces jointes » dans Stockage.",
      "Auspex never deletes inside these libraries. Photos: Settings › iCloud › “Optimize Mac Storage” (originals stay in iCloud). Messages: “Review large attachments” in Storage.")}</p>
    <div class="acts"><button class="ghost small" data-open="photos">${T("Ouvrir Photos", "Open Photos")}</button>
      <button class="ghost small" data-open="storage">${T("Pièces jointes de Messages", "Messages attachments")}</button></div></div>`;
}
$("#growth-measure").addEventListener("click", async () => {
  await post("/api/growth/measure").catch(() => {});
  setTimeout(loadGrowth, 800);
});
$("#clean-btn").addEventListener("click", async () => {
  if (!cleanData || !cleanData.count) return;
  const G = { caches: T("Caches d'applis fermées", "Caches of closed apps"), logs: T("Journaux", "Logs"),
              dev: T("Caches de téléchargement (outils)", "Tool download caches"), installers: T("Installateurs déjà utilisés", "Used installers") };
  const html = Object.entries(cleanData.groups).filter(([, l]) => l.length).map(([k, l]) =>
    `<h4 class="cl-h">${G[k]} · ${fmtBytes(l.reduce((t, i) => t + i.size, 0))}</h4>` +
    l.map(i => `<label class="cl-row"><input type="checkbox" data-cl="${esc(i.id)}" checked><span>${esc(i.name)}${i.note ? ` <small>${esc(i.note)}</small>` : ""}</span><b>${fmtBytes(i.size)}</b></label>`).join("")).join("")
    + `<p class="hint">${T("Tout part à la Corbeille. Les applis recréent leurs caches au besoin.", "Everything goes to the Trash. Apps rebuild their caches as needed.")}</p>`;
  const ok = await modal(T(`Nettoyer ${fmtBytes(cleanData.total)} sans risque ?`, `Clean ${fmtBytes(cleanData.total)} safely?`), html,
    [{ label: T("Annuler", "Cancel"), value: false }, { label: T("Mettre à la Corbeille", "Move to Trash"), value: true, cls: "primary" }]);
  if (!ok) return;
  const ids = $$("[data-cl]").filter(c => c.checked).map(c => c.dataset.cl);
  let r; try { r = await post("/api/clean/run", { ids }); } catch (e) { return; }
  toast(r.ok ? T(`${fmtBytes(r.freed)} mis à la Corbeille. Vide-la quand tu veux pour récupérer la place.`, `${fmtBytes(r.freed)} moved to the Trash. Empty it to get the space back.`)
             : T("Rien n'a pu être nettoyé.", "Nothing could be cleaned."), r.ok ? "ok" : "err", 8000);
  loadCare();
});

// ---- mémoire gaspillée
async function loadWaste() {
  let r; try { r = await getJSON("/api/ram-waste"); } catch (e) { $("#waste").innerHTML = `<p class="empty">${T("Lecture impossible.", "Could not read.")}</p>`; return; }
  const parts = [];
  if (r.restart) parts.push(`<div class="waste-row warn"><span><b>${T("Redémarrer le Mac", "Restart the Mac")}</b><small>${esc(r.restart.why)}</small></span>
      <button class="ghost small" id="restart-btn">${T("Redémarrer…", "Restart…")}</button></div>`);
  for (const g of r.growing) parts.push(`<div class="waste-row warn"><span><b>${esc(g.name)}</b><small>${T(`a pris ${fmtBytes(g.grow)} en ${g.minutes} min sans redescendre : probablement une fuite. La relancer rend cette mémoire.`, `grew ${fmtBytes(g.grow)} in ${g.minutes} min without going down: probably a leak. Relaunching it frees that memory.`)}</small></span>
      <b>${fmtBytes(g.rss)}</b><button class="ghost small" data-wquit="${g.pid}">${T("Quitter", "Quit")}</button></div>`);
  for (const b of r.background) parts.push(`<div class="waste-row"><span><b>${esc(b.name)}</b><small>${b.label ? T(`lancé tout seul (${esc(b.label)})`, `launched automatically (${esc(b.label)})`) : T("programme en arrière-plan", "background program")} · ${esc(b.path)}</small></span>
      <b>${fmtBytes(b.rss)}</b>${b.can_disable ? `<button class="ghost small" data-wstop="${esc(b.label)}">${T("Ne plus lancer", "Stop launching")}</button>` : "<span></span>"}</div>`);
  $("#waste-head").txt = r.up_days != null ? T(`Mac allumé depuis ${nf(r.up_days, 1)} j`, `Mac up for ${nf(r.up_days, 1)} d`) : "";
  $("#waste").innerHTML = parts.length ? parts.join("") : `<p class="ok-line">${T("Rien ne garde de mémoire pour rien en ce moment.", "Nothing is holding memory for nothing right now.")}</p>`;
  const rb = $("#restart-btn");
  if (rb) rb.addEventListener("click", async () => {
    const ok = await modal(T("Redémarrer le Mac ?", "Restart the Mac?"), `<p>${T("macOS demande à chaque appli d'enregistrer avant de redémarrer, comme le menu Pomme.", "macOS asks each app to save first, like the Apple menu.")}</p>`,
      [{ label: T("Annuler", "Cancel"), value: false }, { label: T("Redémarrer", "Restart"), value: true, cls: "primary" }]);
    if (ok) { const x = await post("/api/restart", { confirm: "REDEMARRER" }).catch(() => null); if (x && !x.ok) toast(esc(x.msg), "err"); }
  });
  $$("[data-wquit]", $("#waste")).forEach(b => b.addEventListener("click", async () => {
    const x = await post("/api/quit-app", { pid: +b.dataset.wquit, force: false }).catch(() => null);
    toast(x && x.ok ? T("Demande de fermeture envoyée.", "Quit request sent.") : esc((x && x.msg) || T("Impossible.", "Failed.")), x && x.ok ? "ok" : "err");
    setTimeout(loadWaste, 3000);
  }));
  $$("[data-wstop]", $("#waste")).forEach(b => b.addEventListener("click", async () => {
    const ok = await modal(T("Ne plus lancer ce programme tout seul ?", "Stop launching this program automatically?"),
      `<p>${T(`« ${esc(b.dataset.wstop)} » ne démarrera plus à l'ouverture de session. Rien n'est supprimé : tu peux le réactiver dans Outils, Programmes lancés au démarrage.`, `“${esc(b.dataset.wstop)}” will no longer start at login. Nothing is deleted: re-enable it in Tools.`)}</p>`,
      [{ label: T("Annuler", "Cancel"), value: false }, { label: T("Ne plus lancer", "Stop launching"), value: true, cls: "primary" }]);
    if (!ok) return;
    const x = await post("/api/startup/toggle", { label: b.dataset.wstop, enable: false }).catch(() => null);
    toast(esc((x && x.msg) || T("Impossible.", "Failed.")), x && x.ok ? "ok" : "err", 7000);
    loadWaste();
  }));
}

// ---- ce que coûte Auspex
async function loadCost() {
  let r; try { r = await getJSON("/api/self"); } catch (e) { return; }
  if (r.parts.some(p => p.cpu_pct == null)) { setTimeout(loadCost, 3000); }
  const mb = v => nf(v / 1024 ** 2, 0) + " Mo";
  $("#self-head").txt = T(`budget du moteur : ${r.budget.rss_mb} Mo`, `engine budget: ${r.budget.rss_mb} MB`);
  $("#self").innerHTML = `<div class="kpis3">` + r.parts.map(p => `<div><span>${esc(p.name)}</span><b>${mb(p.rss)}</b>
      <small>${p.cpu_pct == null ? T("processeur : mesure…", "CPU: measuring…") : T(`${nf(p.cpu_pct, 1)} % d'un cœur`, `${nf(p.cpu_pct, 1)} % of one core`)}</small></div>`).join("")
    + `</div><p class="${r.within ? "ok-line" : "hint"}">${r.within ? T(`Dans le budget : ${mb(r.rss_total)} en tout, sur 8 Go.`, `Within budget: ${mb(r.rss_total)} in all, of 8 GB.`)
        : T(`Au-dessus du budget (${mb(r.engine_rss)}).`, `Over budget (${mb(r.engine_rss)}).`)} ${T(`Historique et journaux : ${fmtBytes(r.logs_size)} sur le SSD.`, `History and logs: ${fmtBytes(r.logs_size)} on disk.`)}</p>`;
}
