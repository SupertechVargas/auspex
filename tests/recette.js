// Recette automatique de l'interface : à coller dans la console de la page d'Auspex (ou à injecter par un outil).
// Visite chaque page, clique sur chaque bouton visible et vérifie qu'il produit un effet :
// une requête, une fenêtre de confirmation, un changement de la page ou un message.
// AUCUNE action ne touche le Mac : toutes les requêtes POST sont interceptées et répondent « refusé (test) »,
// et chaque fenêtre de confirmation est fermée par son premier bouton (Annuler).
(async () => {
  // Une seule recette à la fois : une seconde, lancée pendant la première, verrait les vraies requêtes
  // remises en place par la première à sa fin, et ses clics toucheraient alors le Mac.
  if (window.__recetteEnCours) return "Une recette tourne déjà : attends qu'elle finisse.";
  window.__recetteEnCours = true;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const realFetch = window.fetch;
  const posts = [];
  const gets = [];
  window.fetch = (u, o = {}) => {
    if ((o.method || "GET").toUpperCase() !== "POST" && String(u) !== "/api/ping") gets.push(String(u));
    if ((o.method || "GET").toUpperCase() === "POST") {
      posts.push(String(u));
      return Promise.resolve(new Response(JSON.stringify({ ok: false, msg: "test", done: [], failed: [] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    }
    return realFetch(u, o);
  };
  const errors = [];
  const onErr = e => errors.push(String(e.message || e.reason || e));
  window.addEventListener("error", onErr); window.addEventListener("unhandledrejection", onErr);
  const SKIP = /quit-auspex|set-save|set-reset|theme-import|theme-export/;     // quitter, redémarrer, fichiers, langue : testés à la main
  const results = [];
  // 6.0 : la barre latérale et la barre d'onglets (Verre, Tableau) portent les mêmes pages : chacune une fois.
  const pages = [...new Set([...document.querySelectorAll(".nav[data-view]")].map(a => a.dataset.view))];
  for (const v of pages) {
    document.querySelector(`.nav[data-view="${v}"]`).click();
    await wait(2500);
    // Affichage Tableau : on sélectionne la première ligne de chaque tableau, pour tester aussi les boutons du panneau de détails.
    for (const tr of document.querySelectorAll(`#v-${v} .tbl-host:not([hidden]) tbody tr[data-k]:first-child`)) { tr.click(); await wait(100); }
    const view = document.body;
    const btns = [...view.querySelectorAll("button")].filter(b => b.offsetParent && !b.disabled && !b.closest('[data-pref="lang"]'));
    for (const b of btns) {
      const id = b.id || b.dataset.open || b.dataset.m || (b.className + ":" + b.textContent.trim().slice(0, 30));
      if (SKIP.test(id)) continue;
      if (!b.isConnected) { results.push({ page: v, bouton: id, effet: "remplacé (liste redessinée)" }); continue; }
      const before = document.body.innerHTML.length, nPosts = posts.length, nGets = gets.length, nToasts = document.querySelectorAll(".toast").length;
      try { b.click(); } catch (e) { errors.push(id + " : " + e.message); }
      await wait(700);
      const modal = document.getElementById("modal");
      let effect = posts.length > nPosts ? "requête " + posts[posts.length - 1] : null;
      if (modal && !modal.hidden) { effect = effect || "confirmation"; const c = modal.querySelector("#modal-btns button"); c && c.click(); await wait(300); }
      if (!effect && gets.length > nGets) effect = "lecture " + gets[gets.length - 1].split("?")[0];
      if (!effect && document.querySelectorAll(".toast").length > nToasts) effect = "message";
      if (!effect && document.body.innerHTML.length !== before) effect = "page modifiée";
      results.push({ page: v, bouton: id, effet: effect || "AUCUN" });
    }
  }
  window.fetch = realFetch;
  window.__recetteEnCours = false;
  window.removeEventListener("error", onErr); window.removeEventListener("unhandledrejection", onErr);
  const none = results.filter(r => r.effet === "AUCUN");
  window.__recette = { total: results.length, sans_effet: none, erreurs: errors, posts, results };
  return { total: results.length, sans_effet: none.length, erreurs: errors.length };
})();
