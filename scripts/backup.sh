#!/usr/bin/env bash
# Back up the database and uploaded files into backups/themoon-<date>.tar.gz
# Restore steps are in docs/DEPLOY.md.
#
#   ./scripts/backup.sh               nightly-style backup (keeps the 14 newest)
#   ./scripts/backup.sh pre-release   named backup, e.g. before an update (keeps the 5 newest of that name)
set -euo pipefail
cd "$(dirname "$0")/.."

NAME="${1:-themoon}"
[[ "$NAME" =~ ^[a-z0-9-]+$ ]] || { echo "Backup names can only use a-z, 0-9 and -"; exit 1; }
STAMP=$(date +%Y%m%d-%H%M%S)
OUT="backups/$NAME-$STAMP"
mkdir -p "$OUT"

echo "Dumping the database…"
docker compose exec -T db pg_dump -U themoon -d themoon --format=custom > "$OUT/database.dump"

echo "Copying uploads…"
docker compose exec -T app tar -czf - -C /data uploads > "$OUT/uploads.tar.gz"

cp .env "$OUT/env.backup"
cp deploy/livekit.yaml "$OUT/livekit.yaml" 2>/dev/null || true

tar -czf "$OUT.tar.gz" -C backups "$NAME-$STAMP"
rm -rf "$OUT"
chmod 600 "$OUT.tar.gz"
echo "Saved $OUT.tar.gz ($(du -h "$OUT.tar.gz" | cut -f1))"

# keep the 14 newest regular backups, 5 of any named kind
KEEP=14
[[ "$NAME" != themoon ]] && KEEP=5
# shellcheck disable=SC2012
ls -1t backups/"$NAME"-*.tar.gz | tail -n +$((KEEP + 1)) | xargs -r rm -- || true
