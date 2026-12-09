#!/usr/bin/env bash
# Voice relay (TURN) for friends on strict networks, run on the server in the TheMoon folder.
#
#   ./scripts/turn.sh          # turn it on (does nothing if it's already on)
#   ./scripts/turn.sh off      # turn it off again
#   ./scripts/turn.sh status   # say whether it's on
#
# Why: some school/work/hotel Wi-Fi only lets normal web traffic out (TCP port 443), so voice
# can't reach LiveKit on 7881/7882. LiveKit has a TURN relay built in. Caddy already owns
# port 443, so it looks at the name each connection asks for: "turn.<your domain>" goes to
# the relay, everything else is the normal website. No new ports open on the firewall.
#
# DuckDNS answers for every name under your subdomain, so turn.<you>.duckdns.org works
# with no setup. With your own domain, add a DNS record for turn.<domain> first.
set -euo pipefail
cd "$(dirname "$0")/.."

[[ -f .env && -f deploy/livekit.yaml ]] || { echo "Run ./setup.sh first."; exit 1; }
get_env() { sed -n "s/^$1=//p" .env | tail -1; }
DOMAIN=$(get_env DOMAIN)
TURN_DOMAIN="turn.$DOMAIN"
BEGIN="# --- voice relay (scripts/turn.sh) ---"
END="# --- end voice relay ---"

is_on() { grep -qF "$BEGIN" deploy/livekit.yaml && grep -q '^TURN_DOMAIN=.' .env; }

apply() {
  # Caddy reads TURN_DOMAIN at start, LiveKit reads its config at start: restart both.
  docker compose up -d caddy livekit </dev/null 2>&1 | tail -3
  docker compose restart livekit </dev/null >/dev/null 2>&1
}

remove_lines() {
  awk -v b="$BEGIN" -v e="$END" '$0==b{skip=1} !skip{print} $0==e{skip=0}' deploy/livekit.yaml >deploy/livekit.yaml.tmp
  cat deploy/livekit.yaml.tmp >deploy/livekit.yaml && rm -f deploy/livekit.yaml.tmp   # keeps the file's owner and mode
  sed -i '/^TURN_DOMAIN=/d' .env
}

case "${1:-on}" in
  status)
    if is_on; then echo "Voice relay is on ($(get_env TURN_DOMAIN))."; else echo "Voice relay is off."; fi
    ;;
  off)
    if ! is_on && ! grep -qF "$BEGIN" deploy/livekit.yaml; then echo "Voice relay is already off."; exit 0; fi
    remove_lines
    apply
    echo "Voice relay is off."
    ;;
  on)
    if is_on; then echo "Voice relay is on ($(get_env TURN_DOMAIN))."; exit 0; fi
    # The name has to reach this server, or Caddy can't get a certificate for it.
    want=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}' || true)
    got=$(getent ahostsv4 "$TURN_DOMAIN" | awk 'NR==1{print $1}' || true)
    if [[ -z "$got" || "$got" != "$want" ]]; then
      echo "Voice relay not turned on: $TURN_DOMAIN doesn't point at this server yet (it says '${got:-nothing}', expected $want)."
      echo "Add a DNS record for it, then run ./scripts/turn.sh again."
      exit 0
    fi
    remove_lines   # clean up a half-finished earlier run, if any
    cat >>deploy/livekit.yaml <<EOF
$BEGIN
# Built-in TURN relay. Caddy unwraps TLS on port 443 for $TURN_DOMAIN and forwards it here
# with the friend's real address (PROXY protocol). Port 5349 is only reachable inside Docker.
turn:
  enabled: true
  domain: $TURN_DOMAIN
  tls_port: 5349
  external_tls: true
  proxy_protocol: true
  proxy_protocol_trusted_cidrs:
    - 172.16.0.0/12
    - 192.168.0.0/16
    - 10.0.0.0/8
$END
EOF
    echo "TURN_DOMAIN=$TURN_DOMAIN" >>.env
    apply
    echo "Voice relay is on ($TURN_DOMAIN). Caddy gets its certificate in the next minute or so."
    ;;
  *)
    echo "Use: ./scripts/turn.sh [on|off|status]"; exit 1 ;;
esac
