#!/bin/bash
# Testet die Änderungen an Config-Dateien (nur in einem temporären Ordner)
set -euo pipefail
cd "$(dirname "$0")"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
swiftc -o "$OUT/test" Sources/AIClients.swift Sources/Paths.swift Sources/Shell.swift Tests/main.swift
"$OUT/test"
