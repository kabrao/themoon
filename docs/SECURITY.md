# Security notes

TheMoon is built for a group of friends on a server you control. This page explains what it protects, how, and what it doesn't do, so you can decide what's OK to talk about on it.

## What's exposed to the internet

Only two things listen publicly:

- **Caddy** on 80/443: the website, the API, Socket.IO, and `/rtc` (LiveKit's signaling). LiveKit's admin API is *not* forwarded.
  Connections to `turn.<domain>` on 443 go to LiveKit's built-in TURN relay instead (Caddy handles the TLS). The relay needs the per-call credentials LiveKit hands out, and it only relays to LiveKit's own media port, so it can't be used as an open proxy.
- **LiveKit** on 7881/TCP and 7882/UDP: encrypted voice and video packets (WebRTC, DTLS-SRTP).

Postgres and the app server sit on Docker's internal network and can't be reached from outside. The app runs as a non-root user inside its container.

## Accounts and sessions

- Passwords are hashed with **Argon2id** (19 MiB memory, 2 passes), the OWASP-recommended setting. Login takes the same time whether or not the username exists, so it doesn't reveal who has an account.
- A session is a random 256-bit token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. The database only stores its SHA-256 hash, so a leaked database doesn't give working sessions. Sessions last 30 days from last use, and **User settings → Devices** shows and logs out every session.
- Changing your password logs out your other sessions.
- Login, sign-up, password reset, messages, typing and uploads are rate limited.
- Who can make an account is set by `REGISTRATION` in `.env`: `invite` (the default: you need an invite link to sign up), `open` (anyone with the address can sign up; TheMoon's own server uses this) or `closed`. Either way, joining a server (space) needs an invite link, and invite links can expire and have a use limit.
- If sign-ups are open (`REGISTRATION=open`), there's also a server-wide cap of 30 new accounts an hour, and each person gets a storage allowance for attachments (`UPLOAD_QUOTA_MB`, 2 GB by default; admins have no limit).
- Password resets are one-time links that an admin makes (there's no email). They expire after 24 hours.

## Requests

- **CSRF:** besides `SameSite=Lax`, every request that changes something must come from your own site (checked with the `Origin` / `Sec-Fetch-Site` headers). The Socket.IO connection checks `Origin` too.
- **XSS:** chat formatting is parsed into React elements, never injected as HTML. The Content Security Policy only allows scripts from your own domain, so even a bug there can't run injected inline scripts.
- **Permissions** are checked on the server for every action, not just hidden in the UI. Nobody can give a role permissions they don't have themselves, or moderate someone with a higher role.
- **No link previews are fetched by the server**, so links in chat can't be used to make your server request internal addresses (SSRF).

## Uploads

- File types are detected from the file's contents, not its name.
- JPEG, PNG and WebP photos are re-encoded, which removes EXIF data like GPS location and camera info. Avatars, banners and emojis are always re-encoded.
- Videos (MP4/MOV/WebM) are re-packaged with ffmpeg to remove metadata like location tags.
- SVG is never displayed as an image (it can contain scripts).
- Files are served with `X-Content-Type-Options: nosniff` and a sandboxing CSP. Anything that isn't a safe image/video/audio type is served as a download.
- Every file needs you to be logged in, and attachments also need access to the channel they were posted in. Others get a 404.
- Each person can have at most 3 uploads going at once, and an upload that would go over their allowance is refused before it reaches the disk (sending many files at the same moment can't beat the limit).
- When a ban deletes someone's recent messages, their files are deleted from the disk too.

## Voice and video

- To join a voice channel or call, the server gives you a token for **that one room**, valid for 10 minutes (only needed to connect). It never allows side-channel data messages. Whether it allows talking, camera or screen share depends on your role's permissions.
- Kicking, banning or disabling someone, or removing them from a group call, also cuts them off the media server right away.
- Starting calls is limited to 5 a minute, so nobody can ring your phone nonstop.

## Notifications while TheMoon is closed (web push)

- If you turn on notifications in the browser, it registers with your browser's push service (Google, Mozilla or Apple run these). The server sends DMs, mentions and calls there only while you're not connected.
- The message preview (who sent it and up to 200 characters) is encrypted end to end between your server and your browser, so the push service can't read it.
- The key pair is made on the server's first start and kept in the database. A subscription belongs to one login, so logging out (or logging out a device in **Devices**) stops it.
- The desktop app doesn't use this; it shows its own notifications.

## GIFs and YouTube

- GIF searches go through your server, so the KLIPY/GIPHY key stays secret. KLIPY gets an anonymous hash, not anyone's real user ID.
- GIFs can only be embedded from the official KLIPY/GIPHY CDNs. The GIF images themselves load straight from those CDNs, so KLIPY/GIPHY can see the IP address of whoever views them.
- YouTube links show a thumbnail from `i.ytimg.com`. The video player only loads (from `youtube-nocookie.com`) when someone clicks play.

## What TheMoon does *not* do

Know these before deciding what to share on it:

- **Messages aren't end-to-end encrypted.** They're encrypted on the way to the server (HTTPS) but stored readable in the database, the same as Discord. Whoever controls the VPS can read them.
- **Voice and video** are encrypted between each person and the server, but the server can technically see/hear the media it forwards.
- Uploads are stored as normal files on the VPS disk.
- Rate limits are kept in memory, so they reset if the app restarts.
- It's made for a trusted group. There's no spam filtering or abuse reporting like a big public platform would need.

## Keeping your server safe

- Use SSH keys and turn off SSH password login.
- Run `apt update && apt upgrade -y` regularly, and `./scripts/update.sh` when there's a new TheMoon version.
- If you don't need open sign-ups, use `REGISTRATION=invite`, and delete invite links you don't need anymore (Server settings → Invites).
- Backups include your `.env` with all the passwords and keys (database password, LiveKit secret, API keys). That goes for every copy, including the ones copied to your PC (`TheMoon-backups`). Store them somewhere private.
- Testing TheMoon's security yourself is a great exercise. Just do it against your own server.
- `server/test/security.test.ts` is a set of attacks that must all fail (logged-out access, CSRF, reading other servers and DMs, role escalation, path tricks on `/files`, access that should end on kick, ban, logout or disable). It runs with `npm test`. Add a test there when you find a new one.
