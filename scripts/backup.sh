#!/usr/bin/env bash
# Back up the database and uploaded files into backups/themoon-<date>.tar.gz
# Restore steps are in docs/DEPLOY.md.
set -euo pipefail
cd "$(dirname "$0")/.."

STAMP=$(date +%Y%m%d-%H%M)
OUT="backups/themoon-$STAMP"
mkdir -p "$OUT"

echo "Dumping the database…"
docker compose exec -T db pg_dump -U themoon -d themoon --format=custom > "$OUT/database.dump"

echo "Copying uploads…"
docker compose exec -T app tar -czf - -C /data uploads > "$OUT/uploads.tar.gz"

cp .env "$OUT/env.backup"
cp deploy/livekit.yaml "$OUT/livekit.yaml" 2>/dev/null || true

tar -czf "$OUT.tar.gz" -C backups "themoon-$STAMP"
rm -rf "$OUT"
chmod 600 "$OUT.tar.gz"
echo "Saved $OUT.tar.gz ($(du -h "$OUT.tar.gz" | cut -f1))"

# keep the 14 newest backups
# shellcheck disable=SC2012
ls -1t backups/themoon-*.tar.gz | tail -n +15 | xargs -r rm -- || true
