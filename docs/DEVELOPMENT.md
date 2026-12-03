# Working on TheMoon

How to run TheMoon on your own computer to change things, and how the code is laid out.

## Run it locally

You need Node.js 22 or newer and Docker.

```bash
npm install

# Postgres + a LiveKit voice server in dev mode
docker compose -f docker-compose.dev.yml up -d
```

Make a `.env` in the project root:

```bash
DATABASE_URL=postgres://themoon:themoon@localhost:5432/themoon
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
LIVEKIT_PUBLIC_URL=ws://localhost:7880
REGISTRATION=open
```

(`devkey` / `secret` are the keys LiveKit uses in `--dev` mode.)

Then, in two terminals:

```bash
npm run dev:server   # API + realtime on http://localhost:3000, restarts on save
npm run dev:client   # the web app on http://localhost:5173, hot reload
```

Open http://localhost:5173. Browsers allow mic and camera on `localhost` even without HTTPS, so voice works locally. To test with two users, use a normal window and a private window.

## Checks

```bash
npm run typecheck    # TypeScript, server + client
npm test             # server tests (needs the dev Postgres from above)
npx tsx client/scripts/test-markdown.ts   # chat formatting parser
```

The server tests start a real server against a throwaway `themoon_test` database (dropped and re-created each run). Point them at another Postgres with `TEST_DATABASE_URL`.

## Build like production

```bash
npm run build        # client → client/dist, server → server/dist/index.js
npm start            # serves the API and the built web app on :3000
```

The Docker image does exactly this (see `Dockerfile`).

## Layout

```
shared/types.ts        API + realtime types and the permission bits, used by both sides
server/
  src/index.ts         startup: waits for Postgres, runs migrations, starts HTTP + Socket.IO
  src/app.ts           Express app, security headers, CSRF guard, static files
  src/routes/          REST API (auth, users, guilds, channels, misc, files)
  src/realtime.ts      Socket.IO: presence, typing, voice states, DM calls
  src/access.ts        permission math (roles, role hierarchy, DMs) and who can see what
  src/storage.ts       uploads: type sniffing, image re-encoding, video metadata stripping
  src/livekit.ts       voice/video tokens
  src/gifs.ts          KLIPY / GIPHY proxy
  migrations/          SQL migrations, applied in order at startup
  test/                integration + unit tests (vitest)
client/
  src/lib/             API client, store (zustand), socket, markdown, emoji, sounds
  src/voice/voice.ts   LiveKit room, devices, push to talk, screen share
  src/components/      UI (layout, chat, voice, settings, modals, pickers)
  src/pages/           login/setup, invite, password reset
desktop/               Electron app (main.js, setup + screen picker pages)
deploy/                Caddyfile (+ livekit.yaml, made by setup.sh)
scripts/               backup / restore / update
```

## Adding a database change

Add a new file in `server/migrations/` with the next number, like `002_add_threads.sql`. It runs once, in a transaction, the next time the server starts. Never edit a migration that already ran on your server; add a new one instead.

## How the pieces talk

- The browser loads the app from the server and calls `/api/...` with a session cookie.
- Live updates (messages, typing, presence, who's in voice) come over Socket.IO at `/socket.io`.
- Voice and video go to LiveKit. The server hands out a short token for one channel; the browser connects to `wss://your-domain/rtc` (Caddy forwards that to LiveKit) and media flows over UDP 7882.
