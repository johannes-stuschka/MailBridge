#!/bin/bash
# Lässt eine App oder ein Disk-Image von Apple prüfen (notarisieren) und heftet das Ticket an.
#   ./notarize.sh build/MailBridge.app
# Braucht eine Signatur mit "Developer ID Application" und den App-Store-Connect-Schlüssel (Team Key):
# NOTARY_KEY (Pfad zur .p8-Datei), NOTARY_KEY_ID und NOTARY_ISSUER_ID.
set -euo pipefail
TARGET="$1"
AUTH=(--key "$NOTARY_KEY" --key-id "$NOTARY_KEY_ID" --issuer "$NOTARY_ISSUER_ID")
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

UPLOAD="$TARGET"
if [[ -d "$TARGET" ]]; then
  UPLOAD="$WORK/upload.zip"
  ditto -c -k --norsrc --keepParent "$TARGET" "$UPLOAD"
fi

xcrun notarytool submit "$UPLOAD" "${AUTH[@]}" --wait --timeout 20m --output-format json > "$WORK/result.json" || true
cat "$WORK/result.json"; echo
STATUS="$(plutil -extract status raw -o - "$WORK/result.json" || true)"
if [[ "$STATUS" != Accepted ]]; then
  # Die Gründe einer Ablehnung stehen nur im Protokoll bei Apple
  ID="$(plutil -extract id raw -o - "$WORK/result.json")" && xcrun notarytool log "$ID" "${AUTH[@]}" || true
  echo "Nicht notarisiert: $TARGET"
  exit 1
fi
xcrun stapler staple "$TARGET"
