#!/usr/bin/env bash
# Back up the database and uploaded files into backups/themoon-<date>.tar.gz
# Restore steps are in docs/DEPLOY.md.
#
#   ./scripts/backup.sh               nightly-style backup (keeps the 7 newest)
#   ./scripts/backup.sh pre-release   named backup, e.g. before an update (keeps the 5 newest of that name)
#
# Works whether or not the app is running (only the database has to be up).
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077

NAME="${1:-themoon}"
[[ "$NAME" =~ ^[a-z0-9-]+$ ]] || { echo "Backup names can only use a-z, 0-9 and -"; exit 1; }
STAMP=$(date +%Y%m%d-%H%M%S)
OUT="backups/$NAME-$STAMP"
mkdir -p backups

# If anything fails, don't leave a half-written backup behind (it would look like a good one).
done_ok=0
# Messages about failures go to stderr, so they still show when a caller hides the normal output.
cleanup() { [[ $done_ok == 1 ]] || { rm -rf "$OUT" "$OUT.tar.gz"; echo "The backup failed, so nothing was saved." >&2; }; }
trap cleanup EXIT

# Keep the 7 newest regular backups, 5 of any named kind (pre-release, pre-restore, ...).
# Make room for this one first, so a nearly full disk can't block every backup from then on.
KEEP=7
[[ "$NAME" != themoon ]] && KEEP=5
# shellcheck disable=SC2012
prune() { ls -1t backups/"$NAME"-*.tar.gz 2>/dev/null | tail -n +$(($1 + 1)) | xargs -r rm -- || true; }
prune $((KEEP - 1))

# </dev/null on every docker command: when this runs from a script that arrives on stdin
# (scripts/release.sh), docker would otherwise swallow the rest of that script.
uploads_kb=$(docker compose run --rm --no-deps -T --entrypoint du app -sk /data/uploads </dev/null 2>/dev/null | awk 'END {print $1 + 0}') || uploads_kb=0
free_kb=$(df -Pk backups | awk 'NR == 2 {print $4}')
# A backup needs room for the uploads twice (the copy, then the packed file) plus 1 GB to spare.
need_kb=$((2 * uploads_kb + 1048576))
if (( free_kb < need_kb )); then
  echo "Not enough free disk space for a backup: $((free_kb / 1024)) MB free, it needs about $((need_kb / 1024)) MB (uploads are $((uploads_kb / 1024)) MB)." >&2
  echo "Delete old files in backups/ or free up space, then try again." >&2
  exit 1
fi

mkdir -p "$OUT"
echo "Dumping the database…"
docker compose exec -T db pg_dump -U themoon -d themoon --format=custom </dev/null > "$OUT/database.dump"

echo "Copying uploads…"
docker compose run --rm --no-deps -T --entrypoint sh app -c 'tar -czf - -C /data uploads' </dev/null > "$OUT/uploads.tar.gz"

cp .env "$OUT/env.backup"
cp deploy/livekit.yaml "$OUT/livekit.yaml" 2>/dev/null || true

echo "Checking the backup…"
[[ -s "$OUT/database.dump" ]] || { echo "The database dump is empty." >&2; exit 1; }
docker compose exec -T db pg_restore -l < "$OUT/database.dump" >/dev/null || { echo "The database dump can't be read back." >&2; exit 1; }
tar -tzf "$OUT/uploads.tar.gz" >/dev/null || { echo "The uploads copy can't be read back." >&2; exit 1; }

tar -czf "$OUT.tar.gz" -C backups "$NAME-$STAMP"
tar -tzf "$OUT.tar.gz" >/dev/null || { echo "The finished backup file can't be read back." >&2; exit 1; }
rm -rf "$OUT"
chmod 600 "$OUT.tar.gz"
done_ok=1
echo "Saved $OUT.tar.gz ($(du -h "$OUT.tar.gz" | cut -f1))"

prune "$KEEP"
