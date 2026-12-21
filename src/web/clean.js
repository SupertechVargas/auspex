/* « Nettoyer mon Mac » : à la fin du Bilan de santé, une étape par famille de fichiers, avec un compteur.
   Rien n'est coché d'office ; chaque étape part à la Corbeille (route protégée par Touch ID). */
"use strict";

const CL_SAFE = ["caches", "logs", "installers", "dev", "wallpapers"];   // se recréent ou se retéléchargent
let clRun = null;   // { steps, at, moved, count, before }

/* Appelé par loadCheckup : le bouton n'existe que quand un bilan est terminé. */
function cleanReady(ready, score) {
  $("#cl-start").hidden = !ready || !!clRun;
  if (clRun && clRun.rescoring && ready) { clRun.rescoring = false; clRun.after = score; clDraw(); }
  if (ready && !clRun) $("#cl-start").dataset.score = score;
}

async function clScan() {
  await post("/api/scan", {});
  for (;;) {
    const st = await getJSON("/api/scan");
    $("#cl-bar").style.width = 100 * st.progress + "%"; $("#cl-step").txt = st.step;
    if (!st.running) return st.result;
    await sleep(500);
  }
}

$("#cl-start").addEventListener("click", async () => {
  clRun = { steps: [], at: 0, moved: 0, count: 0, before: $("#cl-start").dataset.score, after: null };
  $("#cl-start").hidden = true; $("#cl-panel").hidden = false;
  $("#cl-body").innerHTML = `<div class="scan-prog"><div class="bar"><i id="cl-bar"></i></div><span id="cl-step"></span></div>`;
  let res;
  try { res = await clScan(); } catch (e) { res = null; }
  if (!res) { $("#cl-body").innerHTML = `<p class="empty">${T("L'analyse a échoué. Réessaie.", "The scan failed. Try again.")}</p>`; clRun = null; return; }
  clRun.steps = res.categories
    .map(c => ({ key: c.key, title: c.title, items: c.items.filter(i => i.trashable).sort((a, b) => b.size - a.size), state: "wait", moved: 0 }))
    .filter(s => s.items.length)
    .sort((a, b) => (CL_SAFE.includes(b.key) - CL_SAFE.includes(a.key)));
  if (clRun.steps.length) clRun.steps[0].state = "now";
  clDraw();
});

const clSum = l => l.reduce((t, i) => t + i.size, 0);

function clDraw() {
  const r = clRun, step = r.steps[r.at], done = r.at >= r.steps.length;
  const label = { wait: T("en attente", "waiting"), now: T("en cours", "now"), done: T("fait", "done"), skip: T("passé", "skipped") };
  const list = r.steps.map(s => `<li class="cl-${s.state}"><i></i><span>${esc(s.title)}</span><b>${s.state === "done" ? fmtBytes(s.moved) : fmtBytes(clSum(s.items))}</b><small>${label[s.state]}</small></li>`).join("");
  const total = r.steps.length || 1;
  let body;
  if (!done) {
    body = `<h3>${esc(step.title)}</h3>
      ${CL_SAFE.includes(step.key) ? "" : `<p class="hint"><b>${T("Fichiers personnels : vérifie avant de cocher.", "Personal files: check before ticking.")}</b></p>`}
      <div class="cl-items">${step.items.slice(0, 40).map(i => `<label><input type="checkbox" data-cl="${esc(i.id)}"> <span>${esc(i.name)}<small>${esc(i.path)}</small></span><b>${fmtBytes(i.size)}</b></label>`).join("")}</div>
      <div class="row-btns"><button class="primary" id="cl-go" disabled>${T("Mettre à la Corbeille", "Move to Trash")}</button>
        <button class="ghost" id="cl-all">${T("Tout cocher", "Tick all")}</button>
        <button class="ghost" id="cl-skip">${T("Passer", "Skip")}</button>
        <button class="linkbtn" id="cl-stop">${T("Arrêter", "Stop")}</button></div>`;
  } else {
    body = `<h3>${r.count ? T(`Terminé : ${fmtBytes(r.moved)} mis à la Corbeille`, `Done: ${fmtBytes(r.moved)} moved to the Trash`) : T("Terminé : rien n'a été déplacé", "Done: nothing was moved")}</h3>
      ${r.count ? `<p class="hint">${T("La place ne sera libre qu'une fois la Corbeille vidée (page Stockage).", "Space is only freed once the Trash is emptied (Storage page).")}</p>` : ""}
      <p class="hint">${r.after != null ? T(`Note de santé : ${esc(r.before)} → ${esc(r.after)}`, `Health score: ${esc(r.before)} → ${esc(r.after)}`) : T("Nouveau bilan en cours…", "New check running…")}</p>
      <div class="row-btns"><button class="ghost" data-go-view="storage">${T("Ouvrir Stockage", "Open Storage")}</button>
        <button class="ghost" data-go-view="memory">${T("Voir la mémoire", "See memory")}</button>
        <button class="linkbtn" id="cl-close">${T("Fermer", "Close")}</button></div>`;
  }
  $("#cl-body").innerHTML = `<div class="cl-head"><div class="cl-total"><b>${fmtBytes(r.moved)}</b><small>${T("mis à la Corbeille", "moved to Trash")}</small></div>
      <div class="bar"><i style="width:${100 * Math.min(r.at, total) / total}%"></i></div></div>
    <ul class="cl-steps">${list}</ul>${body}`;
  if (done) { $("#cl-close").addEventListener("click", () => { clRun = null; $("#cl-panel").hidden = true; loadCheckup(); }); return; }
  const boxes = $$("[data-cl]"), go = $("#cl-go"), sync = () => { go.disabled = !boxes.some(b => b.checked); };
  boxes.forEach(b => b.addEventListener("change", sync));
  $("#cl-all").addEventListener("click", () => { boxes.forEach(b => { b.checked = true; }); sync(); });
  $("#cl-skip").addEventListener("click", () => clNext("skip"));
  $("#cl-stop").addEventListener("click", clFinish);
  go.addEventListener("click", async () => {
    const ids = boxes.filter(b => b.checked).map(b => b.dataset.cl), items = step.items.filter(i => ids.includes(i.id));
    const ok = await modal(T(`Mettre ${items.length} élément(s) à la Corbeille ?`, `Move ${items.length} item(s) to the Trash?`),
      `<p>Total : <b>${fmtBytes(clSum(items))}</b>. ${T("Rien n'est effacé : tu peux tout remettre depuis la Corbeille.", "Nothing is erased: you can put it all back from the Trash.")}</p>`,
      [{ label: T("Annuler", "Cancel"), value: false }, { label: T("Mettre à la Corbeille", "Move to Trash"), value: true, cls: "primary" }]);
    if (!ok) return;
    go.disabled = true;
    let res; try { res = await post("/api/trash", { ids }); } catch (e) { sync(); return; }
    const moved = items.filter(i => (res.done || []).includes(i.id));
    step.moved = clSum(moved); r.moved += step.moved; r.count += moved.length;
    if (res.failed && res.failed.length) toast(T(`${res.failed.length} élément(s) protégés ou en cours d'utilisation : laissés en place.`, `${res.failed.length} item(s) protected or in use: left in place.`), "err", 8000);
    clNext(moved.length ? "done" : "skip");
  });
}

function clNext(state) {
  const r = clRun;
  r.steps[r.at].state = state; r.at++;
  if (r.at >= r.steps.length) return clFinish();
  r.steps[r.at].state = "now";
  clDraw();
}

function clFinish() {
  const r = clRun;
  r.steps.forEach(s => { if (s.state === "now" || s.state === "wait") s.state = "skip"; });
  r.at = r.steps.length;
  if (r.count) { r.rescoring = true; post("/api/checkup/start", {}).then(() => setTimeout(loadCheckup, 300)).catch(() => {}); }
  else r.after = r.before;
  clDraw();
}

document.addEventListener("click", e => {
  const b = e.target.closest("[data-go-view]");
  if (b) location.hash = b.dataset.goView;
});
