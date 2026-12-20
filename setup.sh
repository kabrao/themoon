#!/usr/bin/env bash
# TheMoon setup: asks a few questions, writes .env + deploy/livekit.yaml, then starts everything.
# Safe to run again: it keeps your existing passwords and keys.
set -euo pipefail
cd "$(dirname "$0")"

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
fail() { printf '  \033[31m✗\033[0m %s\n' "$*"; exit 1; }

rand_hex() { openssl rand -hex "$1"; }

NO_START=0
[[ "${1:-}" == "--no-start" ]] && NO_START=1

bold "TheMoon setup"
echo

# ---------------------------------------------------------------- checks
command -v openssl >/dev/null || fail "openssl is missing. Install it: sudo apt install -y openssl"
if [[ $NO_START -eq 0 ]]; then
  command -v docker >/dev/null || fail "Docker isn't installed. Install it with: curl -fsSL https://get.docker.com | sudo sh"
  docker compose version >/dev/null 2>&1 || fail "Docker Compose isn't available. Update Docker (the get.docker.com script includes it)."
  docker info >/dev/null 2>&1 || fail "Can't talk to Docker. Run this script with sudo, or add yourself to the docker group."
  ok "Docker is ready"
fi

# ---------------------------------------------------------------- existing settings
get_env() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- || true; }

KEEP=0
if [[ -f .env ]]; then
  echo "Found an existing .env."
  read -rp "Keep your current settings? [Y/n] " ans
  if [[ -z "$ans" || "$ans" =~ ^[Yy] ]]; then KEEP=1; fi
fi

if [[ $KEEP -eq 1 ]]; then
  DOMAIN=$(get_env DOMAIN)
  APP_NAME=$(get_env APP_NAME)
  POSTGRES_PASSWORD=$(get_env POSTGRES_PASSWORD)
  LIVEKIT_API_KEY=$(get_env LIVEKIT_API_KEY)
  LIVEKIT_API_SECRET=$(get_env LIVEKIT_API_SECRET)
  [[ -n "$DOMAIN" && -n "$POSTGRES_PASSWORD" && -n "$LIVEKIT_API_KEY" && -n "$LIVEKIT_API_SECRET" ]] || fail ".env is missing values. Run again and choose n to rebuild it."
  ok "Using existing settings for $DOMAIN"
else
  # Never throw away the database password if one exists: the database would refuse it.
  POSTGRES_PASSWORD=$(get_env POSTGRES_PASSWORD)
  LIVEKIT_API_KEY=$(get_env LIVEKIT_API_KEY)
  LIVEKIT_API_SECRET=$(get_env LIVEKIT_API_SECRET)
  [[ -z "$POSTGRES_PASSWORD" ]] && POSTGRES_PASSWORD=$(rand_hex 24)
  [[ -z "$LIVEKIT_API_KEY" ]] && LIVEKIT_API_KEY="API$(rand_hex 6)"
  [[ -z "$LIVEKIT_API_SECRET" ]] && LIVEKIT_API_SECRET=$(rand_hex 32)

  echo
  echo "1) Your domain. With DuckDNS it looks like: themoon.duckdns.org"
  while true; do
    read -rp "   Domain: " DOMAIN
    DOMAIN=$(echo "$DOMAIN" | tr '[:upper:]' '[:lower:]' | sed -E 's#^https?://##; s#/.*$##; s/[[:space:]]//g')
    [[ "$DOMAIN" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] && break
    echo "   That doesn't look like a domain. Try again."
  done

  echo
  read -rp "2) App name [TheMoon]: " APP_NAME
  APP_NAME=${APP_NAME:-TheMoon}

  echo
  echo "3) GIF search (optional). Free key at https://partner.klipy.com"
  read -rp "   KLIPY API key (press Enter to skip): " KLIPY_API_KEY

  cat > .env <<EOF
# Made by setup.sh on $(date -u +%Y-%m-%d). Apply changes with: docker compose up -d
DOMAIN=$DOMAIN
APP_NAME=$APP_NAME
REGISTRATION=invite

POSTGRES_PASSWORD=$POSTGRES_PASSWORD
LIVEKIT_API_KEY=$LIVEKIT_API_KEY
LIVEKIT_API_SECRET=$LIVEKIT_API_SECRET

KLIPY_API_KEY=${KLIPY_API_KEY:-}
GIPHY_API_KEY=

MAX_UPLOAD_MB=50
PROCESS_VIDEOS=true
EOF
  chmod 600 .env
  ok "Wrote .env"
fi

# ---------------------------------------------------------------- LiveKit config
mkdir -p deploy
cat > deploy/livekit.yaml <<EOF
# Made by setup.sh. Voice/video server settings.
port: 7880
rtc:
  # TCP fallback for networks that block UDP
  tcp_port: 7881
  # all voice/video traffic uses this one UDP port
  udp_port: 7882
  # find the server's public IP automatically
  use_external_ip: true
keys:
  $LIVEKIT_API_KEY: $LIVEKIT_API_SECRET
logging:
  level: info
EOF
# Has the LiveKit secret. The LiveKit container runs as root, so it can still read it.
chmod 640 deploy/livekit.yaml
ok "Wrote deploy/livekit.yaml"

# ---------------------------------------------------------------- DNS check
echo
PUBLIC_IP=""
if command -v curl >/dev/null; then
  PUBLIC_IP=$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || curl -fsS --max-time 5 https://ifconfig.me 2>/dev/null || true)
fi
DNS_IP=$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR==1{print $1}' || true)
SHOW_IP="$PUBLIC_IP"
[[ -z "$SHOW_IP" ]] && SHOW_IP="this server's public IP"
if [[ -z "$DNS_IP" ]]; then
  warn "$DOMAIN doesn't point anywhere yet. Point it at $SHOW_IP (see docs/DEPLOY.md, step 2)."
elif [[ -n "$PUBLIC_IP" && "$DNS_IP" != "$PUBLIC_IP" ]]; then
  warn "$DOMAIN points to $DNS_IP, but this server is $PUBLIC_IP. HTTPS won't work until they match."
else
  ok "$DOMAIN points to this server ($DNS_IP)"
fi

if [[ $NO_START -eq 1 ]]; then
  echo
  bold "Files are ready. Start with: docker compose up -d --build"
  exit 0
fi

# ---------------------------------------------------------------- start
echo
bold "Building and starting TheMoon (the first build takes a few minutes)…"
docker compose up -d --build

echo
echo "Waiting for the app to come up…"
for i in $(seq 1 60); do
  if docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    ok "TheMoon is running"
    break
  fi
  sleep 3
  [[ $i -eq 60 ]] && warn "Still starting. Check logs with: docker compose logs -f app"
done

# Voice relay on port 443 for friends on strict networks (needs turn.<domain> to point here too).
./scripts/turn.sh || warn "The voice relay didn't turn on. Voice still works; see docs/DEPLOY.md."
./scripts/network-tune.sh || warn "The network buffers weren't raised. Streams still work."

echo
bold "All set! Open https://$DOMAIN"
echo "  • The first account you create becomes the admin."
echo "  • Make a server, then use 'Invite people' to get links for your friends."
echo "  • If the page doesn't load yet, give Caddy a minute to get the HTTPS certificate:"
echo "      docker compose logs -f caddy"
