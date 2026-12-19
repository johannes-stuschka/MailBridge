#!/bin/bash
# Testet Config-Änderungen und den Update-Ablauf (nur in temporären Ordnern, ohne Internet)
set -euo pipefail
cd "$(dirname "$0")"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
swiftc -o "$OUT/test" Sources/AIClients.swift Sources/Paths.swift Sources/Shell.swift Sources/Updater.swift Tests/main.swift
"$OUT/test"
