#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
VERSION="$(node -p "require('./package.json').version")"
TARGET_ARCH="${TARGET_ARCH:-$(uname -m)}"
case "$TARGET_ARCH" in
  aarch64|arm64) TARGET_ARCH="arm64" ;;
  x86_64|amd64|x64) TARGET_ARCH="x64" ;;
esac
export TARGET_ARCH

node scripts/prepare-flatpak.mjs
rm -rf packaging/flatpak/build packaging/flatpak/repo
flatpak-builder --user --force-clean --repo=packaging/flatpak/repo packaging/flatpak/build packaging/flatpak/com.daydiff.Daydiff.yml
mkdir -p release
OUT="release/daydiff-${VERSION}-linux-${TARGET_ARCH}.flatpak"
flatpak build-bundle packaging/flatpak/repo "$OUT" com.daydiff.Daydiff --runtime-repo=https://flathub.org/repo/flathub.flatpakrepo
ls -lh "$OUT"
