#!/usr/bin/env bash
# Bakes every night sky picture the app uses into client/public/sky/ (needs Node and ffmpeg).
#   ./client/scripts/sky-bake/bake-all.sh            # all of them
#   ./client/scripts/sky-bake/bake-all.sh core deep  # just these
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../../public/sky"
mkdir -p "$out"
names=("$@")
[ ${#names[@]} -eq 0 ] && names=(today-hd core deep horizon)
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
for n in "${names[@]}"; do
  node "$here/bake.mjs" "$n" 4096 2304 "$out/$n-4096.avif"
  node "$here/bake.mjs" "$n" 1920 1080 "$tmp/$n.png"
  ffmpeg -loglevel error -y -i "$tmp/$n.png" -c:v libaom-av1 -still-picture 1 -crf 18 -cpu-used 4 -pix_fmt yuv444p10le "$out/$n-1920.avif"
  # the small picture for the choice in settings
  ffmpeg -loglevel error -y -i "$tmp/$n.png" -vf "scale=480:270:flags=area" -c:v libwebp -quality 92 "$out/$n-thumb.webp"
done
ls -la "$out"
