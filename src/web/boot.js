/* Auspex — avant le premier dessin : clair ou sombre, et affichage choisi (évite un éclair de la mauvaise couleur).
 * app.js reprend ensuite la main (applyLook). Rien d'autre ici. */
"use strict";
(() => {
  let look = {};
  try { look = JSON.parse(localStorage.getItem("auspex-look") || "{}") || {}; } catch (e) { look = {}; }
  const r = document.documentElement;
  const theme = ["light", "dark"].includes(look.theme) ? look.theme : "auto";
  const dark = theme === "dark" || (theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  r.dataset.scheme = dark ? "dark" : "light";
  r.dataset.layout = ["auspex", "verre", "tableau"].includes(look.layout) ? look.layout : "auspex";
})();
