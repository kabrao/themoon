#!/usr/bin/env bash
# Ship a change: new desktop app version + updated live server, in one go.
#
#   ./scripts/release.sh            # 1.2.0 -> 1.2.1
#   ./scripts/release.sh minor      # 1.2.0 -> 1.3.0
#   ./scripts/release.sh 2.0.0      # pick the number yourself
#   ./scripts/release.sh --skip-checks   # skip the type check and tests (emergencies only)
#
# What it does:
#   1. bumps the desktop app version, commits it and tags it (v1.2.1)
#   2. pushes the branch and the tag to GitHub
#   3. sends the code to the server, which runs the checks (type check + tests) and builds the
#      Windows installer and Linux app in a throwaway folder. If either fails, nothing live changes.
#   4. backs up, rebuilds the website/API and waits until it's healthy
#   5. only then puts the installer in /downloads/desktop, so every desktop app sees "Restart to update"
#
# If the new website/API misbehaves, go back with ./scripts/rollback.sh on the server.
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

bump="patch"
skip_checks=0
for arg in "$@"; do
  case "$arg" in
    --skip-checks) skip_checks=1 ;;
    *) bump=$arg ;;
  esac
done

current=$(sed -n 's/^  "version": "\([0-9.]*\)".*/\1/p' desktop/package.json | head -1)
IFS=. read -r major minor patch <<<"$current"
case "$bump" in
  patch) next="$major.$minor.$((patch + 1))" ;;
  minor) next="$major.$((minor + 1)).0" ;;
  major) next="$((major + 1)).0.0" ;;
  [0-9]*.[0-9]*.[0-9]*) next="$bump" ;;
  *) echo "Use: ./scripts/release.sh [patch|minor|major|1.2.3] [--skip-checks]"; exit 1 ;;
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

echo "==> Checking and building on the server (checks, website, Windows installer and Linux app, about 10 to 15 minutes)"
echo "    It prints a line every 30 seconds while it works, so you can tell it isn't stuck."
"${SSH[@]}" "VERSION=$next SKIP_CHECKS=$skip_checks bash -s" <<'REMOTE'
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
# The same checks as GitHub Actions (checks.yml): type check, server tests against a throwaway
# Postgres on a private Docker network, and the markdown test. All in throwaway containers.
run_checks() {
  local net="themoon-checks-$$" pg="themoon-checks-db-$$" rc=0
  docker network create "$net" >/dev/null </dev/null
  docker run -d --rm --name "$pg" --network "$net" --network-alias pg --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_USER=themoon -e POSTGRES_PASSWORD=themoon -e POSTGRES_DB=themoon \
    postgres:17-alpine >/dev/null </dev/null || rc=$?
  if [[ $rc == 0 ]]; then
    # -h 127.0.0.1: the first-start setup server only listens on a socket, so this waits for the real one.
    for _ in $(seq 1 60); do
      docker exec "$pg" pg_isready -h 127.0.0.1 -U themoon -d themoon >/dev/null 2>&1 </dev/null && break
      sleep 1
    done
    docker run --rm --network "$net" \
      -v /root/themoon-build:/w -w /w \
      -v themoon-npm-cache:/root/.npm \
      -e TEST_DATABASE_URL=postgres://themoon:themoon@pg:5432/themoon_test \
      node:24.24-slim \
      sh -c "npm ci --no-audit --no-fund --loglevel=error && npm run typecheck && npm test && npx tsx client/scripts/test-markdown.ts" \
      >/root/themoon-checks.log 2>&1 </dev/null || rc=$?
  fi
  docker rm -f "$pg" >/dev/null 2>&1 </dev/null || true
  docker network rm "$net" >/dev/null 2>&1 </dev/null || true
  # The checks leave root-owned node_modules behind; the installer build makes its own.
  rm -rf /root/themoon-build/node_modules /root/themoon-build/server/node_modules /root/themoon-build/client/node_modules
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
# Waits until the new app answers /api/health from inside its container and reports the new version.
wait_healthy() {
  local v=""
  for _ in $(seq 1 60); do
    v=$(docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/config').then(r=>r.json()).then(j=>console.log(j.version)).catch(()=>process.exit(1))" </dev/null 2>/dev/null || true)
    if [[ "$v" == "$VERSION" ]] && docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" </dev/null >/dev/null 2>&1; then
      return 0
    fi
    sleep 3
  done
  echo "    The app says version '${v:-nothing}', expected $VERSION."
  return 1
}
rollback_hint() {
  echo "The desktop update was NOT published, so desktop apps stay on the old version."
  echo "To put the old website/API back: ssh in, then: cd /root/themoon && ./scripts/rollback.sh"
  echo "Logs: docker compose logs --tail 100 app"
}

# 1. Everything that can fail happens in a throwaway copy first, so a failure changes nothing live.
rm -rf themoon-build && mkdir themoon-build
tar -xzf themoon-server.tar.gz -C themoon-build --strip-components=1
if [[ "$SKIP_CHECKS" == 1 ]]; then
  echo "    Skipping the checks (--skip-checks)."
else
  step "running the checks (type check and tests)" run_checks \
    || { tail -40 /root/themoon-checks.log; echo "The checks failed (full log: /root/themoon-checks.log), so nothing live was changed."; exit 1; }
fi
# Build the installer inside Docker (Wine is needed to make the Windows uninstaller).
step "building the Windows and Linux apps" build_apps \
  || { tail -30 /root/themoon-build/build.log; echo "The installer build failed (full log: /root/themoon-build/build.log), so nothing live was changed."; exit 1; }

# 2. Update the live app's code (keeps .env, livekit.yaml, the database, uploads and downloads).
tar -xzf themoon-server.tar.gz

# 3. Back up first (database changes run when the new version starts), then rebuild and restart.
# --pull and the image pulls pick up security fixes for Node, Postgres, Caddy and LiveKit.
cd /root/themoon
# </dev/null matters: this script itself arrives on stdin, and "docker compose exec" in the
# backup would otherwise swallow the rest of it (that's why 1.2.7 to 1.2.9 never rebuilt the app).
echo "    Backing up before the update..."
./scripts/backup.sh pre-release </dev/null >/dev/null || { echo "The backup before updating failed, so the live site wasn't changed."; exit 1; }
# Keep the running version as themoon-app:prev, so ./scripts/rollback.sh can go back to it.
if docker image inspect themoon-app:latest >/dev/null 2>&1 </dev/null; then
  docker tag themoon-app:latest themoon-app:prev </dev/null
fi
step "building the website" build_site || { tail -30 /root/themoon-app-build.log; echo "The website/API build failed, so the live site wasn't changed (the desktop update wasn't published either)."; exit 1; }
# Voice relay on port 443 for strict networks: turns itself on once, then does nothing.
./scripts/turn.sh </dev/null || echo "(The voice relay couldn't be turned on. Voice still works as before.)"
# Bigger UDP buffers so bursts of screen share packets aren't thrown away: set once, then does nothing.
./scripts/network-tune.sh </dev/null || echo "(The network buffers couldn't be raised. Streams still work as before.)"
./scripts/codecs.sh </dev/null || echo "(The video kinds couldn't be set. Screen share uses the CPU as before.)"
echo "    Restarting with the new version..."
docker compose up -d </dev/null 2>&1 | tail -5 || { echo "Restarting failed."; rollback_hint; exit 1; }
step "waiting for the new version to be healthy" wait_healthy || { echo "The new version didn't come up healthy."; rollback_hint; exit 1; }

# 4. Only now publish the desktop update. latest.yml goes last, so apps never see a version whose
# installer isn't there yet.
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

# Only removes untagged leftovers: the previous version stays as themoon-app:prev for rollback.sh.
docker image prune -f >/dev/null </dev/null
# Old build layers pile up with every release (8 GB by 1.10.0). Keep the last week's.
docker builder prune -f --filter until=168h >/dev/null 2>&1 </dev/null || true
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
