#!/usr/bin/env bash
# Put a backup from scripts/backup.sh back in place:
#   ./scripts/restore.sh backups/themoon-20261127-0218.tar.gz
#
# Safe order: it checks the backup first, saves a "pre-restore" backup of what's there now,
# restores into a separate database and folder, and only swaps them in once that all worked.
# If anything fails before the swap, the live site is left exactly as it was.
set -euo pipefail
cd "$(dirname "$0")/.."

FILE=${1:-}
if [[ -z "$FILE" || ! -f "$FILE" ]]; then
  echo "Usage: ./scripts/restore.sh backups/themoon-<date>.tar.gz"
  echo "Backups you have:"
  # shellcheck disable=SC2012
  ls -1t backups/*.tar.gz 2>/dev/null || echo "  (none yet)"
  exit 1
fi

echo "Checking the backup…"
tar -tzf "$FILE" >/dev/null 2>&1 || { echo "That file is damaged or isn't a .tar.gz. Nothing changed."; exit 1; }
mkdir -p backups
TMP=$(mktemp -d backups/.restore-XXXXXX)
trap 'rm -rf "$TMP"' EXIT
tar -xzf "$FILE" -C "$TMP"
DIR=$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -1)
if [[ -z "$DIR" || ! -s "$DIR/database.dump" || ! -f "$DIR/uploads.tar.gz" ]]; then
  echo "That file doesn't look like a TheMoon backup. Nothing changed."
  exit 1
fi
# backup.sh stores the uploads as uploads/... inside uploads.tar.gz.
tar -tzf "$DIR/uploads.tar.gz" >/dev/null 2>&1 || { echo "The uploads in that backup are damaged. Nothing changed."; exit 1; }
odd=$(tar -tzf "$DIR/uploads.tar.gz" | grep -v '^uploads\(/\|$\)' || true)
if [[ -n "$odd" ]]; then
  echo "The uploads in that backup have unexpected paths. Nothing changed."
  exit 1
fi
docker compose up -d db </dev/null
until docker compose exec -T db pg_isready -U themoon -d themoon </dev/null >/dev/null 2>&1; do sleep 1; done
docker compose exec -T db pg_restore -l < "$DIR/database.dump" >/dev/null 2>&1 \
  || { echo "The database in that backup can't be read. Nothing changed."; exit 1; }

echo "This replaces ALL current users, messages and uploads with the backup in $FILE."
echo "(A copy of what's there now is saved first as backups/pre-restore-<date>.tar.gz.)"
read -rp "Type yes to continue: " ans
[[ "$ans" == "yes" ]] || { echo "Cancelled. Nothing changed."; exit 1; }

echo "Saving what's there now first…"
./scripts/backup.sh pre-restore </dev/null || { echo "The safety backup failed, so nothing was changed."; exit 1; }

psql_admin() { docker compose exec -T db psql -U themoon -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
psql_admin -c 'drop database if exists themoon_restore' </dev/null >/dev/null
psql_admin -c 'drop database if exists themoon_old' </dev/null >/dev/null

echo "Restoring the database (into a separate copy first)…"
psql_admin -c 'create database themoon_restore' </dev/null >/dev/null
if ! docker compose exec -T db pg_restore -U themoon -d themoon_restore --no-owner --single-transaction --exit-on-error < "$DIR/database.dump"; then
  psql_admin -c 'drop database if exists themoon_restore' </dev/null >/dev/null || true
  echo "The database restore failed, so nothing was changed."
  exit 1
fi

echo "Unpacking uploads (next to the current ones)…"
uploads() { docker compose run --rm --no-deps -T --entrypoint sh app -c "$1"; }
if ! uploads 'set -e; cd /data/uploads; rm -rf .restore-new .restore-old; mkdir .restore-new; tar -xzf - -C .restore-new' < "$DIR/uploads.tar.gz"; then
  uploads 'rm -rf /data/uploads/.restore-new' </dev/null || true
  psql_admin -c 'drop database if exists themoon_restore' </dev/null >/dev/null || true
  echo "Unpacking the uploads failed, so nothing was changed."
  exit 1
fi

echo "Stopping the app and swapping in the backup…"
docker compose stop app </dev/null
swap_failed() {
  # If only the first rename worked, put the live database's name back.
  psql_admin -c 'alter database themoon_old rename to themoon' </dev/null >/dev/null 2>&1 || true
  uploads 'rm -rf /data/uploads/.restore-new' </dev/null || true
  docker compose up -d </dev/null
  echo "Swapping the database failed, so nothing was changed. (The restored copy is left as database themoon_restore.)"
  exit 1
}
psql_admin >/dev/null <<'SQL' || swap_failed
select pg_terminate_backend(pid) from pg_stat_activity where datname = 'themoon' and pid <> pg_backend_pid();
alter database themoon rename to themoon_old;
alter database themoon_restore rename to themoon;
SQL
# Uploads is a Docker volume mounted at /data/uploads, so swap what's inside it, not the folder itself.
# shellcheck disable=SC2016 # runs inside the container, so no expansion here on purpose
if ! uploads '
  set -e
  cd /data/uploads
  mkdir .restore-old
  for f in * .[!.]* ..?*; do
    [ -e "$f" ] || continue
    case "$f" in .restore-new|.restore-old) continue ;; esac
    mv "$f" .restore-old/
  done
  for f in .restore-new/uploads/* .restore-new/uploads/.[!.]* .restore-new/uploads/..?*; do
    [ -e "$f" ] || continue
    mv "$f" .
  done
  rm -rf .restore-new .restore-old' </dev/null; then
  echo "Swapping the uploads failed. The database is restored; the old uploads are in /data/uploads/.restore-old"
  echo "and the backup's in /data/uploads/.restore-new. Your pre-restore backup has everything from before."
  docker compose up -d </dev/null
  exit 1
fi
psql_admin -c 'drop database if exists themoon_old' </dev/null >/dev/null || echo "(Couldn't delete the old database copy themoon_old. It's harmless.)"

echo "Starting everything again…"
docker compose up -d </dev/null
echo "Restored. Your old settings file is inside the backup as env.backup if you ever need it."
echo "Changed your mind? What was there before is in the newest backups/pre-restore-*.tar.gz."
