#!/usr/bin/env bash
# Put a backup from scripts/backup.sh back in place:
#   ./scripts/restore.sh backups/themoon-20261127-0218.tar.gz
set -euo pipefail
cd "$(dirname "$0")/.."

FILE=${1:-}
if [[ -z "$FILE" || ! -f "$FILE" ]]; then
  echo "Usage: ./scripts/restore.sh backups/themoon-<date>.tar.gz"
  echo "Backups you have:"
  ls -1t backups/themoon-*.tar.gz 2>/dev/null || echo "  (none yet)"
  exit 1
fi

echo "This replaces ALL current users, messages and uploads with the backup in $FILE."
read -rp "Type yes to continue: " ans
[[ "$ans" == "yes" ]] || { echo "Cancelled. Nothing changed."; exit 1; }

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
tar -xzf "$FILE" -C "$TMP"
DIR=$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -1)
if [[ ! -f "$DIR/database.dump" || ! -f "$DIR/uploads.tar.gz" ]]; then
  echo "That file doesn't look like a TheMoon backup."
  exit 1
fi

echo "Stopping the app…"
docker compose up -d db
docker compose stop app
until docker compose exec -T db pg_isready -U themoon -d themoon >/dev/null 2>&1; do sleep 1; done

echo "Restoring the database…"
docker compose exec -T db pg_restore -U themoon -d themoon --clean --if-exists --no-owner < "$DIR/database.dump"

echo "Restoring uploads…"
docker compose run --rm --no-deps -T --entrypoint sh app \
  -c 'find /data/uploads -mindepth 1 -delete && tar -xzf - -C /data' < "$DIR/uploads.tar.gz"

echo "Starting everything again…"
docker compose up -d
echo "Restored. Your old settings file is inside the backup as env.backup if you ever need it."
