#!/usr/bin/env bash
# One-step install on a fresh Ubuntu or Debian server. Run from the unzipped themoon folder:
#   sudo bash deploy/install.sh themoon.duckdns.org
# It updates the server, installs Docker, sets up the firewall, then runs setup.sh for you.
# Safe to run again later: it keeps your existing passwords and data.
set -euo pipefail
cd "$(dirname "$0")/.."

DOMAIN=${1:-}
if [[ -z "$DOMAIN" ]]; then
  echo "Usage: sudo bash deploy/install.sh your-name.duckdns.org"
  exit 1
fi
if [[ $EUID -ne 0 ]]; then
  echo "Please run it with sudo: sudo bash deploy/install.sh $DOMAIN"
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
export NEEDRESTART_MODE=a
# Fresh servers run automatic updates on first boot. Make every apt command (ours and Docker's
# installer) wait for them instead of failing with "Could not get lock".
echo 'DPkg::Lock::Timeout "600";' > /etc/apt/apt.conf.d/90themoon-wait-for-lock
step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
# Fresh servers often run automatic updates on first boot; wait for them instead of failing.
apt_get() { apt-get -o DPkg::Lock::Timeout=600 "$@"; }

step "Updating the server (a few minutes)"
apt_get update -y
apt_get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade
apt_get install -y curl openssl ufw ca-certificates

# A little swap helps the first build on small servers.
ram_mb=$(awk '/MemTotal/ {print int($2 / 1024)}' /proc/meminfo)
if [[ $ram_mb -lt 3000 ]] && ! swapon --show | grep -q .; then
  step "Adding 2 GB of swap"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v docker >/dev/null; then
  step "Installing Docker"
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker >/dev/null 2>&1 || true

step "Opening the firewall for SSH, the website and voice"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null
ufw allow 7881/tcp >/dev/null
ufw allow 7882/udp >/dev/null
ufw --force enable >/dev/null
ufw status | sed -n '1,3p'

step "Setting up TheMoon"
chmod +x setup.sh scripts/*.sh
if [[ -f .env ]]; then
  printf 'y\n' | ./setup.sh
else
  printf '%s\n\n\n' "$DOMAIN" | ./setup.sh
fi
