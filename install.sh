#!/bin/bash
# Installe Auspex sur un Mac Apple Silicon : télécharge le code source depuis GitHub, le compile sur ta machine
# et place Auspex.app dans ~/Applications. Aucun droit administrateur, aucun binaire précompilé d'Auspex.
#
# Lecture avant exécution : curl -fsSL https://raw.githubusercontent.com/SupertechVargas/auspex/main/install.sh
# Installation :            curl -fsSL https://raw.githubusercontent.com/SupertechVargas/auspex/main/install.sh | bash
#
# Étapes (rien d'autre n'est fait) :
#   1. vérifie le Mac (Apple Silicon, macOS 13+, outils en ligne de commande d'Apple) ;
#   2. télécharge l'archive du dépôt (https://github.com/SupertechVargas/auspex) dans un dossier temporaire ;
#   3. lance build.sh : télécharge macmon (MIT) et vérifie son empreinte SHA-256, compile, signe « ad hoc » ;
#   4. installe l'app dans ~/Applications/Auspex.app (une ancienne version est mise de côté, pas supprimée) ;
#   5. supprime le dossier temporaire et ouvre l'app.
# Variables facultatives : AUSPEX_DIR (dossier d'installation, défaut ~/Applications), AUSPEX_NO_OPEN=1 (ne pas ouvrir),
# AUSPEX_SRC (dossier source local déjà téléchargé, pour tester sans réseau).
set -euo pipefail

fail() { echo "Auspex : $*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || fail "cette app ne fonctionne que sur macOS."
[ "$(uname -m)" = "arm64" ] || fail "Mac Intel non pris en charge : Auspex demande une puce Apple Silicon (M1 ou plus récent)."
MAJOR="$(sw_vers -productVersion | cut -d. -f1)"
[ "$MAJOR" -ge 13 ] || fail "macOS 13 ou plus récent requis (ce Mac a $(sw_vers -productVersion))."
if ! xcode-select -p >/dev/null 2>&1 || ! command -v swiftc >/dev/null 2>&1; then
  echo "Il manque les outils en ligne de commande d'Apple (nécessaires pour compiler et pour python3)."
  echo "Une fenêtre d'Apple va s'ouvrir : clique sur « Installer », attends la fin, puis relance la même commande."
  xcode-select --install 2>/dev/null || true
  exit 1
fi

DEST="${AUSPEX_DIR:-$HOME/Applications}"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
if [ -n "${AUSPEX_SRC:-}" ]; then
  SRC="$AUSPEX_SRC"
else
  echo "Téléchargement du code d'Auspex…"
  curl -fsSL "https://github.com/SupertechVargas/auspex/archive/refs/heads/main.tar.gz" -o "$TMP/auspex.tar.gz"
  tar -xzf "$TMP/auspex.tar.gz" -C "$TMP"
  SRC="$(find "$TMP" -maxdepth 1 -type d -name 'auspex-*' | head -1)"
  [ -n "$SRC" ] && [ -f "$SRC/build.sh" ] || fail "archive inattendue."
fi

mkdir -p "$DEST"
if [ -d "$DEST/Auspex.app" ]; then
  OLD="$DEST/Auspex-avant-installation-$(date +%Y%m%d-%H%M%S).app"
  mv "$DEST/Auspex.app" "$OLD"
  echo "Ancienne version mise de côté : $OLD"
fi

( cd "$SRC" && APP="$DEST/Auspex.app" ./build.sh )
echo
echo "Auspex est installé : $DEST/Auspex.app"
[ "${AUSPEX_NO_OPEN:-0}" = "1" ] || open "$DEST/Auspex.app"
