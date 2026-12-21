/* « Que faire ? » : pour chaque incident du Diagnostic, ce que ça veut dire et l'action utile. */
"use strict";

const GUIDE = {
  cpu: [T("Ce programme a occupé le processeur longtemps : le Mac chauffe et la batterie fond.", "This program kept the processor busy: heat and battery drain."),
    T("Si c'est une appli ouverte, ferme-la puis rouvre-la. Un processus de macOS (nom en « -d ») se calme seul, souvent après une mise à jour.", "If it is an open app, quit and reopen it. A macOS process (name ending in “d”) usually settles by itself.")],
  disk: [T("Ce programme a beaucoup écrit sur le SSD.", "This program wrote a lot to the SSD."),
    T("Ponctuel : rien à faire. Répété chaque jour : ferme l'appli quand tu ne t'en sers pas.", "Once: nothing to do. Every day: quit the app when unused.")],
  memory: [T("La mémoire était pleine : macOS a fermé des programmes.", "Memory was full: macOS closed programs."),
    T("Ferme les applis et onglets lourds avant d'en ouvrir d'autres.", "Quit heavy apps and tabs before opening more.")],
  crash: [T("L'appli a planté.", "The app crashed."), T("Mets-la à jour. Si ça recommence, réinstalle-la.", "Update it. If it keeps happening, reinstall it.")],
  hang: [T("L'appli ne répondait plus.", "The app stopped responding."), T("Mets-la à jour et vérifie la mémoire disponible.", "Update it and check available memory.")],
  panic: [T("Le Mac a redémarré de force.", "The Mac was forced to restart."),
    T("Débranche les accessoires récents et installe les mises à jour. Si ça se répète, fais un diagnostic Apple.", "Unplug recent accessories and install updates. If it repeats, run Apple Diagnostics.")],
  wakeups: [T("Ce programme réveille trop souvent le processeur.", "This program wakes the processor too often."), T("Ferme-le quand tu es sur batterie.", "Quit it when on battery.")],
  fault: [T("Erreur interne sans plantage visible.", "Internal error with no visible crash."), T("Rien à faire.", "Nothing to do.")],
};

document.addEventListener("click", async e => {
  const b = e.target.closest("[data-guide]");
  if (!b) return;
  const { guide: kind, name, rts } = b.dataset;
  const [what, todo] = GUIDE[kind] || GUIDE.fault;
  let app = null;   // l'incident vise-t-il une appli ouverte en ce moment ?
  try { app = ((await getJSON("/api/apps")).apps || []).find(a => a.name.toLowerCase() === name.toLowerCase()) || null; } catch (err) { app = null; }
  const buttons = [{ label: T("Fermer", "Close"), value: "" }, { label: T("Voir le rapport", "See report"), value: "report" },
    ...(kind === "panic" || kind === "fault" ? [] : [{ label: T("Voir la mémoire", "See memory"), value: "memory" }]),
    ...(app ? [{ label: T(`Quitter ${esc(app.name)}`, `Quit ${esc(app.name)}`), value: "quit", cls: "primary" }] : [])];
  const choice = await modal(esc(name), `<p>${what}</p><p><b>${T("Que faire", "What to do")} :</b> ${todo}</p>`, buttons);
  if (choice === "report") post("/api/diag/reveal", { ts: +rts }).catch(() => {});
  else if (choice === "memory") location.hash = "memory";
  else if (choice === "quit") {
    let r; try { r = await post("/api/quit-app", { pid: app.pid, force: false }); } catch (err) { return; }
    toast(esc(r.msg), r.ok ? "ok" : "err");
  }
});
