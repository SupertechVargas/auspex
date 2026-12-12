#!/bin/bash
# Télécharge macmon (MIT, github.com/vladkens/macmon) et vérifie son empreinte SHA-256
# avant de le placer dans src/bin. Un fichier qui ne correspond pas est refusé.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="v0.12.2"
URL="https://github.com/vladkens/macmon/releases/download/${VERSION}/macmon-${VERSION}-aarch64-apple-darwin.tar.gz"
TAR_SHA="e54ba1424a36f1128d7a2c7aa2ca156768bef456b920902b5b4fc7f8e82ab711"
BIN_SHA="8cf0e3279505553e764fcb7f50c0aae15bfcd9866c8a63ac974081b99183bdf5"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
curl -fsSL "$URL" -o "$TMP/macmon.tar.gz"
echo "${TAR_SHA}  $TMP/macmon.tar.gz" | shasum -a 256 -c - >/dev/null || { echo "Empreinte de l'archive incorrecte : abandon."; exit 1; }
tar -xzf "$TMP/macmon.tar.gz" -C "$TMP" macmon
echo "${BIN_SHA}  $TMP/macmon" | shasum -a 256 -c - >/dev/null || { echo "Empreinte du binaire incorrecte : abandon."; exit 1; }
mkdir -p src/bin
install -m 755 "$TMP/macmon" src/bin/macmon
echo "${BIN_SHA}  macmon" > src/bin/SHA256SUMS
echo "macmon ${VERSION} vérifié et installé dans src/bin."
