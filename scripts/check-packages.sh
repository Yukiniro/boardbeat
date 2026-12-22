#!/usr/bin/env bash
# Run after signature verification. The NSIS bootstrapper itself is 32-bit.
set -euo pipefail
dir=${1:?release directory}
version=${2:?version}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for arch in aarch64 x64; do
  cpu=arm64
  if [[ "$arch" == x64 ]]; then cpu=x86_64; fi
  tar -xOzf "$dir/BoardBeat_${version}_$arch.app.tar.gz" BoardBeat.app/Contents/MacOS/boardbeat > "$tmp/boardbeat"
  file -b "$tmp/boardbeat" | grep -E "Mach-O 64-bit .*($cpu|$arch)( |$)"
done
sevenzip=$(command -v 7zz || command -v 7z)
"$sevenzip" e -tNSIS -so "$dir/BoardBeat_${version}_x64-setup.exe" boardbeat.exe > "$tmp/boardbeat.exe"
file -b "$tmp/boardbeat.exe" | grep -E 'PE32\+ .*x86-64'
