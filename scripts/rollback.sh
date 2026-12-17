#!/usr/bin/env bash
# Go back to the website/API version from before the last release (or update).
#   ./scripts/rollback.sh        asks first
#   ./scripts/rollback.sh -y     no question
#
# scripts/release.sh and scripts/update.sh keep the running version as themoon-app:prev before
# they build a new one. This swaps it back in. Run it again to go forward again.
#
# Database changes (migrations) only go forward. Usually the older version works fine with them.
# If it doesn't (errors after rolling back), restore the backup taken just before the release:
#   ./scripts/restore.sh backups/pre-release-<date>.tar.gz
# (rollback first, then restore, so the restored data starts with the older version)
set -euo pipefail
cd "$(dirname "$0")/.."

if ! docker image inspect themoon-app:prev >/dev/null 2>&1; then
  echo "There's no previous version saved (themoon-app:prev), so there's nothing to go back to."
  exit 1
fi
ver() { docker run --rm --entrypoint node "$1" -p "require('./desktop/package.json').version" 2>/dev/null </dev/null || echo "?"; }
echo "Running now: $(ver themoon-app:latest). Previous: $(ver themoon-app:prev)."
if [[ "${1:-}" != "-y" ]]; then
  read -rp "Type yes to switch to the previous version: " ans
  [[ "$ans" == "yes" ]] || { echo "Cancelled. Nothing changed."; exit 1; }
fi

# Swap the two tags, so a second rollback goes forward again.
docker tag themoon-app:latest themoon-app:swap
docker tag themoon-app:prev themoon-app:latest
docker tag themoon-app:swap themoon-app:prev
docker rmi themoon-app:swap >/dev/null

echo "Restarting the app…"
docker compose up -d --no-build app </dev/null
for _ in $(seq 1 60); do
  if docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" </dev/null >/dev/null 2>&1; then
    echo "Rolled back. The site is running $(ver themoon-app:latest) again."
    echo "Note: the code folder still has the newer code, so a plain \"docker compose up -d --build\" would rebuild it."
    exit 0
  fi
  sleep 3
done
echo "The app didn't come up healthy. Look at: docker compose logs --tail 100 app"
echo "If it complains about the database, restore the pre-release backup: ./scripts/restore.sh backups/pre-release-<date>.tar.gz"
exit 1
