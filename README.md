# TheMoon

A chat app for you and your friends that you host yourself: servers with text and voice channels, DMs and calls, video and screen share. It runs on one small cloud server, and your messages stay on it.

![TheMoon chat](docs/screenshot.png)

## What it does

**Servers.** Create servers with categories, text channels and voice channels. Invite friends with links (they can expire or have a use limit). Roles with colors and permissions, custom emojis (animated too), nicknames per server, kicking and banning.

**Chat.** Formatting (bold, italics, underline, strikethrough, spoilers, code blocks, quotes, headings, lists), replies, reactions, editing, pinning, search, @mentions for people, roles and @everyone, and unread and mention badges. Drag in images, videos and files. GIF search, an emoji picker with `:shortcodes:`, and YouTube links play right in the chat.

**Voice and video.** Voice channels with camera and screen share (up to 1440p, or 1080p at 60 fps). Push to talk or voice activity, noise suppression, a volume slider for each person, mute and deafen.

**DMs.** One-on-one and group DMs (up to 10 people), with voice and video calls that ring.

**You.** Profiles with animated GIF avatars and banners, a bio, pronouns, an accent color and a custom status. Online, idle, do not disturb or invisible. Friends list and friend requests.

**Everywhere.** Works in any modern browser, including phones. There's also a desktop app for Windows and Linux with a tray icon, unread badges and a screen picker that can share your computer's sound on Windows.

## Get it running

Follow **[docs/DEPLOY.md](docs/DEPLOY.md)**. It walks you through renting a VPS, getting a free domain from DuckDNS, and running one setup script. It takes about 30 minutes.

The short version, on an Ubuntu server with Docker:

```bash
./setup.sh
```

## More docs

- [docs/DEPLOY.md](docs/DEPLOY.md): putting it online, backups, updates, fixing problems
- [docs/DESKTOP.md](docs/DESKTOP.md): the Windows and Linux desktop app
- [docs/SECURITY.md](docs/SECURITY.md): how accounts, files and voice are protected, and what isn't
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): running it locally and changing the code

## Built with

TypeScript everywhere. Node.js, Express, Socket.IO and PostgreSQL on the server; React, Vite and Tailwind CSS in the browser; [LiveKit](https://livekit.io) for voice and video; Caddy for HTTPS; Electron for the desktop app. It all runs with Docker Compose.
