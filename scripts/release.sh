#!/usr/bin/env bash
# Ship a change: new desktop app version + updated live server, in one go.
#
#   ./scripts/release.sh            # 1.2.0 -> 1.2.1
#   ./scripts/release.sh minor      # 1.2.0 -> 1.3.0
#   ./scripts/release.sh 2.0.0      # pick the number yourself
#
# What it does:
#   1. bumps the desktop app version, commits it and tags it (v1.2.1)
#   2. pushes the branch and the tag to GitHub
#   3. sends the code to the server, which rebuilds the website/API and builds the Windows installer
#   4. puts the installer in /downloads/desktop, so every desktop app sees "Restart to update"
#
# Run it from Git Bash (Windows) or a Linux terminal, with your changes already committed.
# Your computer doesn't need Node: the installer is built on the server in Docker.
set -euo pipefail
cd "$(dirname "$0")/.."

SERVER="${THEMOON_SERVER:-root@77.216.190.79}"
KEY="${THEMOON_KEY:-$HOME/.ssh/themoon}"
SITE="${THEMOON_SITE:-https://themooon.duckdns.org}"
SSH=(ssh -i "$KEY" -o ServerAliveInterval=30 "$SERVER")

if [[ -n "$(git status --porcelain)" ]]; then
  echo "You have changes that aren't committed yet. Commit them first (git add -A && git commit -m \"...\"), then run this again."
  exit 1
fi

current=$(sed -n 's/^  "version": "\([0-9.]*\)".*/\1/p' desktop/package.json | head -1)
IFS=. read -r major minor patch <<<"$current"
case "${1:-patch}" in
  patch) next="$major.$minor.$((patch + 1))" ;;
  minor) next="$major.$((minor + 1)).0" ;;
  major) next="$((major + 1)).0.0" ;;
  [0-9]*.[0-9]*.[0-9]*) next="$1" ;;
  *) echo "Use: ./scripts/release.sh [patch|minor|major|1.2.3]"; exit 1 ;;
esac
if git rev-parse -q --verify "refs/tags/v$next" >/dev/null; then
  echo "Version $next was already released (tag v$next exists). Pick a higher one."
  exit 1
fi

echo "==> Desktop app $current -> $next"
sed -i "0,/\"version\": \"$current\"/s//\"version\": \"$next\"/" desktop/package.json
# The lockfile has the app's own version twice near the top (and lots of other packages' versions below).
sed -i "1,12 s/\"version\": \"$current\"/\"version\": \"$next\"/" desktop/package-lock.json
git add desktop/package.json desktop/package-lock.json
git commit -q -m "Desktop app $next"
git tag "v$next"

echo "==> Pushing to GitHub"
branch=$(git rev-parse --abbrev-ref HEAD)
for i in 1 2 3 4; do
  git push -q -u origin "$branch" && git push -q origin "v$next" && break
  [[ $i == 4 ]] && { echo "Couldn't push to GitHub. Check your internet and run: git push -u origin $branch --tags"; exit 1; }
  sleep $((i * 2))
done

echo "==> Sending the code to the server"
tmp=$(mktemp -d)
git archive --format=tar.gz --prefix=themoon/ -o "$tmp/themoon-server.tar.gz" HEAD
scp -q -i "$KEY" "$tmp/themoon-server.tar.gz" "$SERVER:/root/themoon-server.tar.gz"
rm -rf "$tmp"

echo "==> Building on the server (website, Windows installer and Linux app, about 6 to 10 minutes)"
echo "    It prints a line every 30 seconds while it works, so you can tell it isn't stuck."
"${SSH[@]}" "VERSION=$next bash -s" <<'REMOTE'
set -euo pipefail
cd /root
# Run a long step and say "still working" every 30 seconds. Before this, the build was silent for
# 6+ minutes and looked frozen.
step() {
  local label=$1 start rc=0 ticker
  shift
  start=$(date +%s)
  echo "    $label..."
  ( while sleep 30; do e=$(( $(date +%s) - start )); echo "    ...still $label ($((e / 60))m $((e % 60))s)"; done ) &
  ticker=$!
  "$@" || rc=$?
  kill "$ticker" 2>/dev/null || true
  wait "$ticker" 2>/dev/null || true
  local e=$(( $(date +%s) - start ))
  [[ $rc == 0 ]] && echo "    Done: $label ($((e / 60))m $((e % 60))s)"
  return $rc
}
build_apps() {
  docker run --rm \
    -v /root/themoon-build/desktop:/project -w /project \
    -v themoon-electron-cache:/root/.cache/electron \
    -v themoon-electron-builder-cache:/root/.cache/electron-builder \
    -v themoon-npm-cache:/root/.npm \
    electronuserland/builder:wine \
    bash -c "npm ci --no-audit --no-fund --loglevel=error && npm run dist:win --silent && npm run dist:linux --silent" >/root/themoon-build/build.log 2>&1 </dev/null
}
build_site() {
  docker compose pull --quiet db livekit </dev/null && docker compose build --pull app caddy </dev/null >/root/themoon-app-build.log 2>&1
}
# Update the live app's code (keeps .env, livekit.yaml, the database, uploads and downloads).
tar -xzf themoon-server.tar.gz

# Build the installer in a throwaway copy, inside Docker (Wine is needed to make the Windows uninstaller).
rm -rf themoon-build && mkdir themoon-build
tar -xzf themoon-server.tar.gz -C themoon-build --strip-components=1
step "building the Windows and Linux apps" build_apps \
  || { tail -30 /root/themoon-build/build.log; echo "The installer build failed (full log: /root/themoon-build/build.log)."; exit 1; }

# Publish it. latest.yml goes last, so apps never see a version whose installer isn't there yet.
out=/root/themoon/downloads/desktop
mkdir -p "$out"
dist=/root/themoon-build/desktop/dist
cp "$dist/TheMoon-Setup-$VERSION.exe" "$dist/TheMoon-Setup-$VERSION.exe.blockmap" "$out/"
cp "$dist"/TheMoon-"$VERSION"-linux-*.AppImage "$out/"
cp "$dist/latest-linux.yml" "$out/latest-linux.yml.tmp" && mv "$out/latest-linux.yml.tmp" "$out/latest-linux.yml"
cp "$dist/latest.yml" "$out/latest.yml.tmp" && mv "$out/latest.yml.tmp" "$out/latest.yml"
# Keep the three newest installers of each kind.
ls -t "$out"/TheMoon-Setup-*.exe | tail -n +4 | while read -r old; do rm -f "$old" "$old.blockmap"; done
ls -t "$out"/TheMoon-*-linux-*.AppImage 2>/dev/null | tail -n +4 | while read -r old; do rm -f "$old"; done
rm -rf /root/themoon-build

# Back up first (database changes run when the new version starts), then rebuild and restart.
# --pull and the image pulls pick up security fixes for Node, Postgres, Caddy and LiveKit.
cd /root/themoon
# </dev/null matters: this script itself arrives on stdin, and "docker compose exec" in the
# backup would otherwise swallow the rest of it (that's why 1.2.7 to 1.2.9 never rebuilt the app).
echo "    Backing up before the update..."
./scripts/backup.sh pre-release </dev/null >/dev/null || { echo "The backup before updating failed, so the live site wasn't changed."; exit 1; }
step "building the website" build_site || { tail -30 /root/themoon-app-build.log; echo "The website/API build failed, so the live site wasn't changed."; exit 1; }
# Voice relay on port 443 for strict networks: turns itself on once, then does nothing.
./scripts/turn.sh </dev/null || echo "(The voice relay couldn't be turned on. Voice still works as before.)"
echo "    Restarting with the new version..."
docker compose up -d </dev/null 2>&1 | tail -5
docker image prune -f >/dev/null
# Old build layers pile up with every release (8 GB by 1.10.0). Keep the last week's.
docker builder prune -f --filter until=168h >/dev/null 2>&1 || true
REMOTE

echo "==> Checking the live site"
for i in $(seq 1 30); do
  if curl -fsS "$SITE/api/health" >/dev/null 2>&1; then break; fi
  sleep 4
done
curl -fsS "$SITE/api/health" && echo
running=$(curl -fsS "$SITE/api/config" | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')
if [[ "$running" != "$next" ]]; then
  echo "Hmm, the live website/API still says version '$running', not $next. Check: ssh -i $KEY $SERVER \"cd /root/themoon && docker compose ps\""
  exit 1
fi
live=$(curl -fsS "$SITE/downloads/desktop/latest.yml" | sed -n 's/^version: *//p')
if [[ "$live" == "$next" ]]; then
  echo "Done. TheMoon $next is live. Desktop apps will show \"Restart to update\" within a couple of hours (or right away from the tray: Check for updates)."
  echo "Installer link for friends: $SITE/downloads/desktop/latest"
  echo "Linux app (AppImage): $SITE/downloads/desktop/latest/linux"
else
  echo "Hmm, the server says the latest desktop version is '$live', not $next. Check: ssh -i $KEY $SERVER \"ls /root/themoon/downloads/desktop\""
  exit 1
fi
