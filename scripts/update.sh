#!/usr/bin/env bash
# Rebuild and restart TheMoon after you copy in a new version of the code.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -d .git ]]; then
  echo "Pulling the latest code…"
  git pull --ff-only
fi

if [[ "${1:-}" != "--no-backup" ]]; then
  echo "Backing up first…"
  ./scripts/backup.sh || { echo "Backup failed, so nothing was changed. Fix it, or run: ./scripts/update.sh --no-backup"; exit 1; }
fi

echo "Rebuilding…"
# Keep the running version, so ./scripts/rollback.sh can go back to it.
if docker image inspect themoon-app:latest >/dev/null 2>&1; then docker tag themoon-app:latest themoon-app:prev; fi
docker compose pull db livekit
docker compose build --pull app caddy
./scripts/turn.sh || echo "(The voice relay couldn't be turned on. Voice still works as before.)"
./scripts/network-tune.sh || echo "(The network buffers couldn't be raised. Streams still work as before.)"
./scripts/codecs.sh || echo "(The video kinds couldn't be set. Screen share uses the CPU as before.)"
docker compose up -d
# Only removes untagged leftovers. The previous version stays as themoon-app:prev.
docker image prune -f >/dev/null
echo "Updated. Database changes are applied automatically when the app starts."
echo "Something wrong? ./scripts/rollback.sh goes back to the version from before."
