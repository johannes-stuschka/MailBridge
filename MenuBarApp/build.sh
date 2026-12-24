#!/bin/bash
# Baut "MailBridge.app" (Menüleisten-App) mit den Xcode Command Line Tools.
#   ./build.sh            -> build/MailBridge.app
#   ./build.sh --install  -> zusätzlich nach /Applications kopieren und starten
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"
# Außerhalb des Projekts bauen: in iCloud-Ordnern (Dokumente) hängt macOS Finder-Attribute an, codesign bricht dann ab
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
APP="$WORK/MailBridge.app"
BIN="MailBridge"

command -v swiftc >/dev/null || { echo "swiftc fehlt: xcode-select --install"; exit 1; }
VERSION="$(/usr/bin/plutil -extract version raw -o - "$ROOT/manifest.json")"

mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/mcp" "$WORK/obj"

# Universal-Binary (Apple Silicon + Intel)
for ARCH in arm64 x86_64; do
  swiftc -O -parse-as-library \
    -target "$ARCH-apple-macos13.0" \
    -o "$WORK/obj/$BIN-$ARCH" \
    Sources/*.swift
done
lipo -create -output "$APP/Contents/MacOS/$BIN" "$WORK/obj/$BIN-arm64" "$WORK/obj/$BIN-x86_64"

sed "s/__VERSION__/$VERSION/g" Info.plist > "$APP/Contents/Info.plist"

# Server mitliefern (daraus baut die App die .mcpb für Claude Desktop)
cp -X AppIcon.icns "$APP/Contents/Resources/"
cp -X "$ROOT/manifest.json" "$ROOT/icon.png" "$ROOT/LICENSE" "$ROOT/README.md" "$APP/Contents/Resources/mcp/"
cp -RX "$ROOT/server" "$APP/Contents/Resources/mcp/server"

# Ohne SIGN_IDENTITY ad hoc signiert, das reicht nur auf dem eigenen Mac. Releases: SIGN_IDENTITY="Developer ID Application".
# Die gehärtete Laufzeit verlangt Apple zum Notarisieren; damit die App Mail nach den Konten fragen darf, braucht sie das Entitlement.
codesign --force --options runtime --timestamp --entitlements MailBridge.entitlements --sign "${SIGN_IDENTITY:--}" "$APP"
rm -rf build
mkdir build
cp -R "$APP" build/
echo "Fertig: $(pwd)/build/MailBridge.app (Server $VERSION)"

if [[ "${1:-}" == "--install" ]]; then
  pkill -x "$BIN" 2>/dev/null || true
  rm -rf "/Applications/MailBridge.app"
  cp -R "$APP" /Applications/
  open "/Applications/MailBridge.app"
  echo "Installiert und gestartet: /Applications/MailBridge.app"
fi
