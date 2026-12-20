#!/usr/bin/env bash
# Bigger network buffers for the voice server, run on the server in the TheMoon folder.
#
#   ./scripts/network-tune.sh          # set them (does nothing if they're already set)
#   ./scripts/network-tune.sh status   # show the current values
#
# Why: Linux lets a program hold only about 200 KB of incoming UDP packets by default. A screen
# share at 5 to 16 Mbps arrives in bursts (a whole video frame at once), so the buffer overflows and
# packets get thrown away before LiveKit reads them. The sharer's browser sees that loss as a bad
# connection and cuts the stream's quality. LiveKit warns about this in its log and asks for 5 MB.
set -euo pipefail
cd "$(dirname "$0")/.."

WANT=7500000
CONF=/etc/sysctl.d/99-themoon-livekit.conf

now() { sysctl -n net.core.rmem_max 2>/dev/null || echo 0; }

case "${1:-on}" in
  status)
    echo "UDP receive buffer max: $(now) (want $WANT)"
    echo "UDP send buffer max:    $(sysctl -n net.core.wmem_max 2>/dev/null || echo '?')"
    exit 0 ;;
  on) ;;
  *) echo "Use: ./scripts/network-tune.sh [on|status]"; exit 1 ;;
esac

if [[ -f "$CONF" ]] && (( $(now) >= WANT )); then
  echo "Network buffers are already set."
  exit 0
fi

printf '%s\n' "# Made by TheMoon scripts/network-tune.sh: room for bursts of video packets (LiveKit)" \
  "net.core.rmem_max = $WANT" "net.core.wmem_max = $WANT" >"$CONF"
sysctl -q -p "$CONF"
echo "Network buffers set to $WANT bytes."
# LiveKit sizes its socket buffer when it starts, so restart it to pick up the new limit.
if docker compose ps --status running livekit </dev/null 2>/dev/null | grep -q livekit; then
  docker compose restart livekit </dev/null >/dev/null 2>&1 && echo "Restarted the voice server (calls reconnect by themselves)."
fi
