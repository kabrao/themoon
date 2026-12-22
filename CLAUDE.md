# TheMoon

TheMoon is Kabra's self-hosted Discord-style chat app for him and his friends (most of them are in Morocco, he's in Gatineau, Canada). Servers with text and voice channels, roles, custom emojis, DMs and group DMs with ringing calls, voice/camera/screen share, GIFs, profiles with animated avatars, a desktop app, and a mobile-friendly website.

Owner: Kabra (GitHub `kabrao`). He prefers plain, everyday English and step-by-step instructions, one step at a time. He's a networking/cybersecurity student, so explain the "why" briefly, but don't bury him in text.

## Where everything lives

| What | Where |
| --- | --- |
| Code | GitHub `kabrao/themoon` (private), branch `main` |
| Live site | https://themooon.duckdns.org |
| Server | Contabo Cloud VPS 4 (4 vCPU, 8 GB RAM, 100 GB SSD), EU region (Germany), Ubuntu 24.04, monthly plan |
| Server IP | `77.216.190.79` (log in as `root`) |
| App folder on the server | `/root/themoon` (settings in `/root/themoon/.env`, never commit it) |
| Domain | DuckDNS subdomain `themooon` (was `themoon-kabra` until Dec 2026) (free; Kabra signs in to duckdns.org with Google). It points at the server IP. If the IP ever changes, update it there. |
| SSH key | On Kabra's Windows PC: `C:\Users\kabra\.ssh\themoon` (private) and `themoon.pub` |
| Desktop app | Windows installer, always the newest: https://themooon.duckdns.org/downloads/desktop/latest (Linux AppImage: `/downloads/desktop/latest/linux`). Installed copies update themselves. Old portable copies (`C:\Users\kabra\Downloads\TheMoon-1.1.0\TheMoon.exe`) show a "Download and install" bar instead. |
| Admin account | `kabra` (first account, so it's the admin) |
| First server | "kabra's server" with #general and a General voice channel |

Kabra's machines: a Windows gaming desktop (where the desktop app and SSH key are) and an Arch Linux + Hyprland laptop.

## How it's built

- `server/`: Node + Express + Socket.IO + PostgreSQL (TypeScript, bundled with esbuild). Migrations in `server/migrations/` run automatically at startup.
- `client/`: React + Vite + Tailwind. Theme colors are in `client/src/styles.css` (`@theme`): black and grey "night" palette, moon-yellow accent.
- `shared/types.ts`: API and realtime types plus permission bits, used by both sides.
- `desktop/`: Electron app (loads the server's website; tray, badges, screen picker with system audio on Windows).
- Voice/video: LiveKit (self-hosted SFU). Caddy handles HTTPS and forwards `/rtc` to LiveKit.
- Everything runs with Docker Compose: `caddy` (built locally with the layer4 plugin), `app`, `db` (Postgres 17), `livekit`.
- Docs: `docs/DEPLOY.md`, `docs/DEVELOPMENT.md`, `docs/DESKTOP.md`, `docs/SECURITY.md`.

## Checks before shipping a change

```bash
npm install
npm run typecheck
npm test                 # needs Postgres: docker compose -f docker-compose.dev.yml up -d
npx tsx client/scripts/test-markdown.ts
```

## Shipping a change (do this after every change)

Pick the smallest way to ship (kabra asked for this, Dec 22 2026):

- **Change touches only `client/`, `server/` or `shared/`:** deploy only the server (see "Deploying only the server" below). No new app version: the desktop app loads the website, so everyone gets it the next time their app or tab is idle.
- **Change touches `desktop/`:** release a new app version with `./scripts/release.sh`. From 1.12.1 on, updates download only the changed parts (about 1 MB for a small change), because the app asks the server for one byte range at a time (`useMultipleRangeRequest: false` in `desktop/updates.js` and `desktop/package.json`).

Either way, get kabra's OK first.

Every change gets pushed to GitHub and released as a new desktop app version, so everyone gets the in-app update prompt. Commit the change, then from the repo root in Git Bash (Windows) or a Linux terminal:

```bash
./scripts/release.sh          # patch bump: 1.2.0 -> 1.2.1 (or "minor", "major", or a number like 2.0.0)
```

It bumps `desktop/package.json`, commits "Desktop app X.Y.Z", tags `vX.Y.Z`, pushes the branch and tag, and sends the code to the server. There, in a throwaway folder, it first runs the checks (type check, server tests against a throwaway Postgres, markdown test) and builds the Windows installer and Linux app (Docker image `electronuserland/builder:wine`, about 5 minutes). If either fails, nothing live changes. Then it takes a `pre-release` backup, keeps the running app image as `themoon-app:prev`, rebuilds the website/API (pulling fresh Caddy/Postgres/LiveKit/Node images), restarts, and waits until the new version is healthy. Only then does it publish the installer to `/root/themoon/downloads/desktop` (served at `/downloads/desktop`), so desktop apps never update to a version whose site failed. It ends by checking `/api/health` and that `latest.yml` shows the new version. `--skip-checks` skips the checks (emergencies only). No Node or Docker is needed on the PC.

How updates reach people:

- Installed desktop app (1.2.0+): checks `<server>/downloads/desktop/latest.yml` at start and every 2 hours, downloads in the background, then shows a "Restart to update" bar (also in the tray menu). Code: `desktop/updates.js` (electron-updater, generic provider) and `client/src/components/layout/UpdateBanner.tsx`.
- Older or portable desktop copies (1.1.0, zips): a "Download and install" bar that opens the newest installer.
- Website on Windows: a one-time, dismissible "TheMoon for Windows X is out" bar.
- Open tabs and the desktop app's page reload themselves to the new website code the next time they're in the background (never during a call or with unsent text). Code: `client/src/lib/freshness.ts`.
- Phones/browsers with notifications on get web push for DMs, mentions and calls while TheMoon is closed (`server/src/push.ts`, `client/src/lib/push.ts`, `client/public/sw.js`). VAPID keys are made automatically and stored in the `app_settings` table.
- Link for friends: https://themooon.duckdns.org/downloads/desktop/latest

The installer isn't code-signed, so Windows SmartScreen asks once at install ("More info" → "Run anyway"). Updates after that install quietly.

## Deploying only the server (no new app version)

The server can't pull from the private repo, so push the code to it. From the repo root (Git Bash, WSL or Linux):

```bash
git archive --format=tar.gz --prefix=themoon/ -o themoon-server.tar.gz HEAD
scp -i ~/.ssh/themoon themoon-server.tar.gz root@77.216.190.79:/root/
ssh -i ~/.ssh/themoon root@77.216.190.79 "tar -xzf themoon-server.tar.gz && cd themoon && (docker tag themoon-app:latest themoon-app:prev || true) && docker compose up -d --build"
```

That keeps the server's `.env`, `deploy/livekit.yaml`, database and uploads. The rebuild takes about 2 to 4 minutes. Check https://themooon.duckdns.org/api/health afterwards (should say `{"ok":true}`).

From Windows PowerShell, the key path is `"$HOME\.ssh\themoon"`.

## Running the server

On the server, inside `/root/themoon`:

- Status: `docker compose ps`
- Logs: `docker compose logs -f app` (or `caddy`, `livekit`, `db`)
- Restart: `docker compose restart`
- Back up now: `./scripts/backup.sh` (database + uploads + settings into `backups/`)
- Restore: `./scripts/restore.sh backups/themoon-<date>.tar.gz` (checks the backup, saves a `pre-restore` backup first, swaps in only once everything worked)
- Roll back a bad release: `./scripts/rollback.sh` (switches to `themoon-app:prev`, the image from before; run again to go forward). Database changes only go forward, so if the old version has trouble with the database, also restore the newest `backups/pre-release-*.tar.gz`.
- Change settings: edit `.env`, then `docker compose up -d`

## Still to do

- [x] GIF search: Klipy test key (100 calls/hour) is in `KLIPY_API_KEY` in the server's `.env` (Dec 10, 2026). To swap it: new key from partner.klipy.com, edit `.env`, `docker compose up -d app`.
- [x] Nightly backups: cron runs `scripts/backup.sh` at 03:30 server time (log in `/var/log/themoon-backup.log`, keeps 7; aborts if the disk is too full). Kabra's PC copies the newest one daily to `C:\Users\kabra\TheMoon-backups` (scheduled task "TheMoon backup copy", `scripts/pull-backups.ps1`).
- [x] Harden SSH: password login is off (`/etc/ssh/sshd_config.d/00-themoon.conf`), root is key-only, fail2ban guards sshd.
- [ ] Clean up extra invite links (Server settings → Invites). They all expire Dec 10 to 11, 2026 anyway.
- [x] Voice relay (TURN) for friends on networks that block voice: LiveKit's built-in TURN on port 443 as `turn.themooon.duckdns.org`. Caddy (custom build with the layer4 plugin, `deploy/caddy/Dockerfile`) routes it by name. `scripts/turn.sh [on|off|status]` on the server; release/update turn it on automatically.

## Known limits

- Sign-ups are open (`REGISTRATION=open`). Each person gets 2 GB of attachments (`UPLOAD_QUOTA_MB`), admins have no limit.
- Messages aren't end-to-end encrypted. The server can read them, same as Discord.
- Push to talk works outside the window only in the desktop app (Windows, or Linux on X11). In the browser, and on Wayland, it only works while focused.
- Sharing system audio with screen share works on Windows only.
- The desktop app isn't code-signed, so Windows shows a SmartScreen warning the first time.
- The browser built into the Claude app blocks the clipboard, mic and camera. Use Chrome or the desktop app to test voice.

## Rules

- Never commit `.env`, `deploy/livekit.yaml`, backups or keys.
- Don't put the server's passwords or API keys in chat or in the repo.
- Keep the UI copy in plain, friendly English with sentence-case labels.
