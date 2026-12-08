#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT_DIR/native/touchid.swift"
OUT_DIR="$ROOT_DIR/native/bin"
OUT="$OUT_DIR/touchid-auth"

mkdir -p "$OUT_DIR"

TMP_ARM="$OUT_DIR/touchid-auth-arm64"
TMP_X64="$OUT_DIR/touchid-auth-x86_64"
rm -f "$TMP_ARM" "$TMP_X64" "$OUT"

# Build a universal (Apple Silicon + Intel) Touch ID binary so the .dmg runs natively on all Macs
if swiftc -O -target arm64-apple-macos13.0 -framework LocalAuthentication -o "$TMP_ARM" "$SRC" 2>/dev/null \
   && swiftc -O -target x86_64-apple-macos13.0 -framework LocalAuthentication -o "$TMP_X64" "$SRC" 2>/dev/null; then
  lipo -create "$TMP_ARM" "$TMP_X64" -output "$OUT"
  rm -f "$TMP_ARM" "$TMP_X64"
  chmod 755 "$OUT"
  echo "Built universal macOS Touch ID helper: $OUT"
  file "$OUT"
else
  rm -f "$TMP_ARM" "$TMP_X64"
  swiftc -O -framework LocalAuthentication -o "$OUT" "$SRC"
  chmod 755 "$OUT"
  echo "Built native macOS Touch ID helper: $OUT"
  file "$OUT"
fi
