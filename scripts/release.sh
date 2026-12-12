#!/bin/bash
# Prépare une publication : compile l'app, la compresse, signe l'archive et calcule les empreintes.
# Ne publie rien : affiche la commande « gh release create » à lancer soi-même après relecture.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="$(sed -n 's/^VERSION="\(.*\)"/\1/p' build.sh)"
grep -q 'publicKeyB64 = ""' app/main.swift && { echo "Ajoute d'abord la clé publique dans app/main.swift (voir scripts/sign-release.swift keygen)."; exit 1; }
DIST="dist"; mkdir -p "$DIST"
APP="$PWD/$DIST/Auspex.app" ./build.sh
ZIP="$DIST/Auspex-$VERSION.zip"
/usr/bin/ditto -c -k --keepParent "$DIST/Auspex.app" "$ZIP"
swift scripts/sign-release.swift sign "$ZIP"
swift scripts/sign-release.swift verify "$ZIP"
( cd "$DIST" && shasum -a 256 "Auspex-$VERSION.zip" > SHA256SUMS )
echo
echo "Prêt dans $DIST/. Pour publier (après relecture) :"
echo "  gh release create v$VERSION $ZIP $ZIP.sig $DIST/SHA256SUMS --title \"Auspex $VERSION\" --notes-file NOTES.md"
