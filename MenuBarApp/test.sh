#!/bin/bash
# Testet Config-Änderungen, IMAP-Konten und den Update-Ablauf (nur in temporären Ordnern, ohne Internet).
# Legt dafür kurz einen Eintrag „de.stuschka.mailbridge.test“ im Schlüsselbund an.
set -euo pipefail
cd "$(dirname "$0")"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
swiftc -o "$OUT/test" Sources/AIClients.swift Sources/ImapAccounts.swift Sources/Paths.swift Sources/Shell.swift Sources/Updater.swift Tests/main.swift
"$OUT/test"
