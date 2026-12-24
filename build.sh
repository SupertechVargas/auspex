#!/bin/bash
# Compile Auspex.app avec son serveur embarqué et l'installe dans ~/Applications.
# Aucun compte développeur requis : l'app est signée « ad hoc » (voir README, Gatekeeper).
set -euo pipefail
cd "$(dirname "$0")"
[ -x src/bin/macmon ] || ./scripts/get-macmon.sh
APP="${APP:-$HOME/Applications/Auspex.app}"
VERSION="6.5.1"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
swiftc -O -target arm64-apple-macos13.0 -o "$TMP/Auspex" app/main.swift
# Lecteur SMART du SSD (interface NVMe d'Apple, sans droits administrateur)
clang -O2 -o src/bin/ssdsmart src/tools/ssdsmart.c -framework IOKit -framework CoreFoundation
clang -O2 -o src/bin/iphoneinfo src/tools/iphoneinfo.c -framework CoreFoundation
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/Auspex"
cp "$TMP/Auspex" "$APP/Contents/MacOS/Auspex"
cp app/Auspex.icns "$APP/Contents/Resources/Auspex.icns"
# Serveur, interface et macmon embarqués (l'app ne dépend d'aucun autre dossier)
cp src/*.py src/config.json "$APP/Contents/Resources/Auspex/"
cp -R src/web src/bin "$APP/Contents/Resources/Auspex/"
cp third_party/macmon/LICENSE "$APP/Contents/Resources/Auspex/bin/macmon-LICENSE"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Auspex</string>
  <key>CFBundleDisplayName</key><string>Auspex</string>
  <key>CFBundleIdentifier</key><string>io.github.supertechvargas.auspex</string>
  <key>CFBundleExecutable</key><string>Auspex</string>
  <key>CFBundleIconFile</key><string>Auspex</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.utilities</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
# Widget du bureau (WidgetKit) : expérimental. Signé ad hoc (sans équipe Apple), macOS l'arrête au démarrage,
# donc il n'est construit que sur demande : AUSPEX_WIDGET=1 ./build.sh
WX="$APP/Contents/PlugIns/AuspexWidget.appex"
if [ "${AUSPEX_WIDGET:-0}" = "1" ]; then
mkdir -p "$WX/Contents/MacOS"
swiftc -O -parse-as-library -application-extension -target arm64-apple-macos14.0 -Xlinker -application_extension -framework WidgetKit -framework SwiftUI -o "$WX/Contents/MacOS/AuspexWidget" app/widget/AuspexWidget.swift
cat > "$WX/Contents/Info.plist" <<WPLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>AuspexWidget</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleSupportedPlatforms</key><array><string>MacOSX</string></array>
  <key>CFBundleDevelopmentRegion</key><string>fr</string>
  <key>CFBundleDisplayName</key><string>Auspex</string>
  <key>CFBundleIdentifier</key><string>io.github.supertechvargas.auspex.widget</string>
  <key>CFBundleExecutable</key><string>AuspexWidget</string>
  <key>CFBundlePackageType</key><string>XPC!</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSExtension</key><dict><key>NSExtensionPointIdentifier</key><string>com.apple.widgetkit-extension</string></dict>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
WPLIST
codesign --force -s - --entitlements app/widget/widget.entitlements "$WX"
fi
codesign --force -s - "$APP"   # sans --deep : le widget garde ses droits
[ -d "$WX" ] && { /usr/bin/pluginkit -a "$WX" 2>/dev/null || true; }
echo "OK : $APP"
