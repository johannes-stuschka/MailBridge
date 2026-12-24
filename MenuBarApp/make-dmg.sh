#!/bin/bash
# Packt build/MailBridge.app in build/MailBridge.dmg: ein Fenster, in dem man die App in den Programme-Ordner zieht.
# Vorher ./build.sh ausführen. Braucht macOS 14 und Python 3.11 oder neuer.
set -euo pipefail
cd "$(dirname "$0")"
APP="$PWD/build/MailBridge.app"
DMG="$PWD/build/MailBridge.dmg"
[[ -d "$APP" ]] || { echo "Erst ./build.sh ausführen"; exit 1; }
python3 -c 'import sys; sys.exit(sys.version_info < (3, 11))' || { echo "Python 3.11 oder neuer fehlt"; exit 1; }

# Außerhalb des Projekts arbeiten, siehe build.sh
WORK="$(mktemp -d)"
MOUNT="$WORK/mount"
trap 'hdiutil detach -quiet "$MOUNT" 2>/dev/null || true; rm -rf "$WORK"' EXIT

python3 -m venv "$WORK/venv"
"$WORK/venv/bin/pip" install --quiet --disable-pip-version-check --require-hashes --only-binary :all: -r dmg-requirements.txt
"$WORK/venv/bin/dmgbuild" -s dmg-settings.py -D app="$APP" "MailBridge" "$WORK/MailBridge.dmg"

# Prüfen, was der Nutzer bekommt: gültige App, Ziel zum Hinziehen, Fensterlayout
mkdir "$MOUNT"
hdiutil attach -quiet -readonly -nobrowse -mountpoint "$MOUNT" "$WORK/MailBridge.dmg"
codesign --verify --strict --deep "$MOUNT/MailBridge.app"
[[ "$(readlink "$MOUNT/Applications")" == /Applications && -f "$MOUNT/.DS_Store" && -f "$MOUNT/.background.tiff" ]] \
  || { echo "Im Disk-Image fehlt etwas"; exit 1; }
hdiutil detach -quiet "$MOUNT"

[[ -z "${SIGN_IDENTITY:-}" ]] || codesign --timestamp --sign "$SIGN_IDENTITY" "$WORK/MailBridge.dmg"
mv -f "$WORK/MailBridge.dmg" "$DMG"
echo "Fertig: $DMG"
