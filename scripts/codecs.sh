#!/usr/bin/env bash
# Which video kinds the voice server accepts, run on the server in the TheMoon folder.
#
#   ./scripts/codecs.sh          # make sure the list is set (does nothing if it already is)
#   ./scripts/codecs.sh status   # say whether it's set
#
# Why: by default LiveKit only accepts the "constrained baseline" kind of H.264. On Windows, the
# desktop app encodes that kind on the CPU, even with an NVIDIA card. The "baseline" and "main"
# kinds go to the graphics card: on kabra's RTX 5070 Ti, 1080p at 57 fps instead of 960x540 at
# 40 fps. LiveKit only accepts those kinds when they're listed by name, and listing anything
# replaces its whole default list, so the full list is written out here.
set -euo pipefail
cd "$(dirname "$0")/.."

[[ -f deploy/livekit.yaml ]] || { echo "Run ./setup.sh first."; exit 1; }
BEGIN="# --- video kinds (scripts/codecs.sh) v1 ---"
END="# --- end video kinds ---"
CONF=deploy/livekit.yaml

case "${1:-on}" in
  status)
    if grep -qF "$BEGIN" "$CONF"; then echo "Video kinds are set."; else echo "Video kinds are LiveKit's defaults."; fi
    exit 0 ;;
  on) ;;
  *) echo "Use: ./scripts/codecs.sh [on|status]"; exit 1 ;;
esac

if grep -qF "$BEGIN" "$CONF"; then
  echo "Video kinds are already set."
  exit 0
fi

# Take out an older version of this block, if any, then check nobody else set room settings.
awk '/^# --- video kinds \(scripts\/codecs.sh\)/{skip=1} !skip{print} /^# --- end video kinds ---$/{skip=0}' "$CONF" >"$CONF.tmp"
if grep -q '^room:' "$CONF.tmp"; then
  rm -f "$CONF.tmp"
  echo "deploy/livekit.yaml already has its own room: settings, so the video kinds weren't added. Add them by hand (see scripts/codecs.sh)."
  exit 0
fi
cat "$CONF.tmp" >"$CONF" && rm -f "$CONF.tmp"   # keeps the file's owner and mode
cat >>"$CONF" <<EOT
$BEGIN
# LiveKit's default list, plus the two kinds of H.264 that graphics cards encode on Windows.
room:
  enabled_codecs:
    - mime: audio/opus
    - mime: audio/red
    - mime: audio/pcmu
    - mime: audio/pcma
    - mime: video/vp8
    - mime: video/h264
    - mime: video/h264
      fmtp_line: level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42001f
    - mime: video/h264
      fmtp_line: level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=4d001f
    - mime: video/vp9
    - mime: video/av1
    - mime: video/h265
    - mime: video/rtx
$END
EOT
echo "Video kinds set."
# LiveKit reads its settings when it starts.
if docker compose ps --status running livekit </dev/null 2>/dev/null | grep -q livekit; then
  docker compose restart livekit </dev/null >/dev/null 2>&1 && echo "Restarted the voice server (calls reconnect by themselves)."
fi
