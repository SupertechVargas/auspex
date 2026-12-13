/* Widget « La puce » : plan de la puce Apple Silicon, chaque cœur s'allume selon sa charge,
 * les boîtiers de mémoire unifiée se remplissent. Survoler une case donne le détail. */
"use strict";
Auspex.widget({
  id: "chip", name: { fr: "La puce", en: "The chip" }, go: "energy",
  description: { fr: "Plan de la puce : chaque cœur CPU et GPU s'allume selon sa charge, la RAM se remplit.", en: "Chip map: every CPU and GPU core lights up with its load, RAM fills up." },
  sizes: ["l", "xl", "full"], size: "xl",
  create(el, api) {
    el.innerHTML = `<div class="wt-die"><svg class="die" viewBox="0 0 560 330" role="img"></svg><div class="die-tip" hidden></div></div>`;
    const svg = el.querySelector("svg"), tip = el.querySelector(".die-tip"), S = api.svg;
    const die = { built: false, cells: [], mem: [] };
    const GiB = 1024 ** 3, nf = api.fmt.nf;
    const uid = "c" + Math.random().toString(36).slice(2, 8);   // identifiants SVG uniques
    function build(s) {
      svg.innerHTML = ""; die.cells = []; die.mem = [];
      const tiers = s.cpu.tiers || [], E = tiers.find(t => t.label === "E"), P = tiers.find(t => t.label === "P");
      const ne = E ? E.cores.length : 4, np = P ? P.cores.length : 4, ng = s.soc.gpu_cores || 8;
      S("rect", { class: "pkg", x: 0, y: 0, width: 560, height: 330, rx: 22 }, svg);
      S("rect", { class: "sil", x: 18, y: 18, width: 372, height: 294, rx: 10 }, svg);
      const block = (x, y, w, h, label, n, cols, kind, tier) => {
        const g = S("g", {}, svg);
        S("rect", { class: "blk", x, y, width: w, height: h, rx: 7 }, g);
        S("text", { class: "lbl", x: x + 10, y: y + 17 }, g).textContent = label;
        const sl = S("text", { class: "lbl s", x: x + w - 10, y: y + 17, "text-anchor": "end" }, g);
        const rows = Math.ceil(n / cols), gap = 6, cw = (w - 20 - gap * (cols - 1)) / cols, ch = (h - 34 - gap * (rows - 1)) / rows;
        for (let i = 0; i < n; i++) {
          const cx = x + 10 + (i % cols) * (cw + gap), cy = y + 26 + Math.floor(i / cols) * (ch + gap);
          const r = S("rect", { class: "core", x: cx, y: cy, width: cw, height: ch, rx: 5, fill: tok("--die-cell") }, g);
          const t = S("text", { class: "lbl s", x: cx + cw / 2, y: cy + ch / 2 + 4, "text-anchor": "middle" }, g);
          die.cells.push({ r, t, kind, tier, i });
        }
        return sl;
      };
      die.eSub = block(32, 34, 160, 128, api.t({ fr: "Cœurs E", en: "E cores" }), ne, 2, "cpu", "E");
      die.pSub = block(204, 34, 172, 128, api.t({ fr: "Cœurs P", en: "P cores" }), np, 2, "cpu", "P");
      die.gSub = block(32, 174, 344, 124, `GPU ${ng} ${api.t({ fr: "cœurs", en: "cores" })}`, ng, Math.ceil(ng / 2), "gpu");
      const memGb = s.soc.mem_gb || 8, packs = 2;
      const defs = S("defs", {}, svg), lg = S("linearGradient", { id: uid + "g", x1: 0, y1: 1, x2: 0, y2: 0 }, defs);
      die.stops = [S("stop", { offset: "0", "stop-color": tok("--accent") }, lg), S("stop", { offset: "1", "stop-color": tok("--teal-sys") }, lg)];
      for (let k = 0; k < packs; k++) {
        const y = 18 + k * 152, g = S("g", {}, svg);
        S("rect", { class: "ram", x: 408, y, width: 134, height: 142, rx: 10 }, g);
        const clip = S("clipPath", { id: uid + "m" + k }, g); S("rect", { x: 408, y, width: 134, height: 142, rx: 10 }, clip);
        const fill = S("rect", { x: 408, y: y + 142, width: 134, height: 0, fill: `url(#${uid}g)`, "clip-path": `url(#${uid}m${k})`, style: "transition: y .8s, height .8s" }, g);
        S("text", { class: "lbl", x: 420, y: y + 22 }, g).textContent = `RAM ${memGb / packs} ${api.fmt.GB}`;
        die.mem.push({ fill, y, sub: S("text", { class: "lbl s", x: 420, y: y + 38 }, g) });
      }
      die.built = true;
    }
    // Couleurs lues dans tokens.css (clair/sombre, accent) : aucune couleur écrite ici.
    const tok = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    const rgb = h => /^#[0-9a-f]{6}$/i.test(h) ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) : [128, 128, 128];
    let pal = null, palKey = "";
    const heat = u => {
      const key = document.documentElement.dataset.scheme + tok("--accent");
      if (!pal || key !== palKey) { palKey = key;
        pal = [[0, rgb(tok("--die-cell"))], [.35, rgb(tok("--accent"))], [.7, rgb(tok("--teal-sys"))], [.85, rgb(tok("--orange"))], [1, rgb(tok("--red"))]];
        if (die.stops) { die.stops[0].setAttribute("stop-color", tok("--accent")); die.stops[1].setAttribute("stop-color", tok("--teal-sys")); } }
      u = Math.max(0, Math.min(1, u || 0));
      for (let i = 1; i < pal.length; i++) if (u <= pal[i][0]) {
        const [a, ca] = pal[i - 1], [b, cb] = pal[i], f = (u - a) / (b - a);
        return `rgb(${ca.map((v, k) => Math.round(v + (cb[k] - v) * f)).join(",")})`;
      }
      return `rgb(${pal[pal.length - 1][1].join(",")})`;
    };
    svg.addEventListener("mousemove", ev => {
      const c = die.cells.find(x => x.r === ev.target);
      if (!c || !c.info) { tip.hidden = true; return; }
      const box = el.getBoundingClientRect(); tip.hidden = false;
      tip.style.left = ev.clientX - box.left + "px"; tip.style.top = ev.clientY - box.top + "px"; tip.textContent = c.info;
    });
    svg.addEventListener("mouseleave", () => { tip.hidden = true; });
    return {
      update(s) {
        if (!die.built && (s.cpu.tiers || []).length) build(s);
        if (!die.built) return;
        api.meta(s.soc.chip || "");
        const by = {}; for (const t of s.cpu.tiers) by[t.label] = t;
        const g = s.gpu;
        for (const c of die.cells) {
          let u, info;
          if (c.kind === "cpu") { const t = by[c.tier], core = t && t.cores[c.i]; u = core ? core.u : 0;
            info = `${api.t({ fr: "Cœur", en: "Core" })} ${c.tier}${c.i + 1} : ${nf(u * 100)} % ${api.t({ fr: "à", en: "at" })} ${nf(core && core.f)} MHz`; }
          else { u = g.usage || 0; info = `GPU : ${nf(u * 100)} % ${api.t({ fr: "à", en: "at" })} ${nf(g.freq)} MHz ${api.t({ fr: "(macOS ne donne qu'une valeur pour tous les cœurs)", en: "(macOS reports a single value for all cores)" })}`; }
          c.r.setAttribute("fill", heat(u)); c.t.textContent = u >= 0.005 ? nf(u * 100) + "%" : ""; c.info = info;
        }
        if (by.E) die.eSub.textContent = `${nf(by.E.freq)} / ${nf(by.E.fmax)} MHz`;
        if (by.P) die.pSub.textContent = `${nf(by.P.freq)} / ${nf(by.P.fmax)} MHz`;
        die.gSub.textContent = `${nf(g.freq)} / ${nf(g.fmax)} MHz`;
        const m = s.mem; if (m.total) {
          const frac = m.used / m.total;
          die.mem.forEach((p, k) => {
            const h = 142 * Math.max(0, Math.min(1, frac * 2 - k));
            p.fill.setAttribute("y", p.y + 142 - h); p.fill.setAttribute("height", h);
            p.sub.textContent = k === 0 ? `${nf(m.used / GiB, 1)} ${api.fmt.GB} ${api.t({ fr: "utilisés", en: "used" })}` : `${api.t({ fr: "pression", en: "pressure" })} ${nf(m.pressure_pct)} %`;
          });
        }
      },
    };
  },
});
