# The desktop app

The desktop app is the same TheMoon you get in the browser, in its own window, plus:

- a tray icon, and it can keep running when you close the window
- an unread badge on the taskbar icon
- "Start when I log in"
- its own screen share picker, and on Windows you can share your computer's sound with your screen

It opens https://themooon.duckdns.org by itself, so nobody has to type an address. The address is `HOME_SERVER` in `desktop/main.js`: change it there if you run your own TheMoon and build your own app. To try the app against another server without a build, start it with `THEMOON_URL` set (for example `THEMOON_URL=http://localhost:3000`).

If the server can't be reached, the app says so and opens TheMoon as soon as it answers again.

## Windows

Download the installer from your server at `https://<your server>/downloads/desktop/latest` (for us: https://themooon.duckdns.org/downloads/desktop/latest) and run it. You get a Start menu entry, a desktop shortcut and an uninstaller.

Windows may say **"Windows protected your PC"** the first time. That's because the app isn't signed with a paid certificate. Click **More info → Run anyway**.

### Updates

The installed app keeps itself up to date, like Discord. It checks your server when it starts and every 2 hours, downloads a new version in the background, then shows **Restart to update** at the top of the app (and in the tray menu). You can also right-click the tray icon → **Check for updates**.

Copies from before 1.2.0, and copies unzipped from a .zip, can't update themselves. They show **Download and install** instead, which grabs the new installer.

To publish a new version, run `./scripts/release.sh` from the repo root. It builds the installer on the server (in Docker) and puts it in `downloads/desktop/` there. To build an installer yourself on Windows with Node.js 22+: `cd desktop`, `npm ci`, `npm run dist:win`. It ends up in `desktop\dist\`.

## Linux (Arch, Hyprland and friends)

Download the newest AppImage from `https://<your-site>/downloads/desktop/latest/linux`, then:

```bash
chmod +x TheMoon-*-linux-x86_64.AppImage
./TheMoon-*-linux-x86_64.AppImage
```

The AppImage updates itself the same way as the Windows app (it replaces its own file).

On Arch, AppImages need FUSE 2: `sudo pacman -S fuse2`.

Screen sharing on Wayland goes through the desktop portal, so you get your desktop's own "pick a screen" dialog. On Hyprland that's `xdg-desktop-portal-hyprland` with PipeWire running, which most Hyprland setups already have.

To build it yourself: `cd desktop && npm ci && npm run dist:linux`.

## Good to know

- **Push to talk** works even when TheMoon isn't the focused window (in a game, for example). The app only watches your push-to-talk key, and only while you're in a voice channel with push to talk on. In the browser it only works while the tab is focused. On Linux under Wayland (Hyprland, GNOME), apps can't see keys pressed in other windows, so there it only works while the window is focused.
- **Sharing your computer's sound** with screen share works on Windows only. On Linux and Mac, Electron can't capture system audio.
- The app only gives mic, camera and screen permissions to your TheMoon server, not to any other site.
- **Friends on Mac** can use the website in Chrome or Safari, which does everything the app does except the tray and badge.
- **Watch together** (desktop app only): in a call, press the clapperboard button and paste the page of a video (an anime site, YouTube...). It shows in the call where a stream would. Everyone who presses "Watch together" opens their own copy of the page, and it plays in step with the person who started it: play, pause, jumps and the next episode follow them. They can turn on "Let friends control" so others can drive too. Nothing is streamed or downloaded through the server; each person's app loads the page itself. The page runs sealed off from TheMoon (its own session that TheMoon's page can't see, no permissions, no pop-ups, no downloads, can't leave the site it was opened on except for Google's sign-in pages). Sign-ins there are kept on that PC, so you can sign in once to your own YouTube account (Premium means no ads); "Sign out of every site in watch together" in the start box clears them. Ads are blocked with Ghostery's open-source blocker (lists cached in the app's data folder as `watch-adblock.bin`), YouTube's "Skip ad" is pressed as soon as it shows, and while an ad plays the others wait (leader's ad) or catch up after (your own ad). A full screen button fills the screen with the page; Esc brings it back. Paid services with DRM (Netflix and the like) don't work. Code: `desktop/watch.js`, `desktop/watch-frame.js`, `client/src/voice/watch.ts`, and the `watch:*` events in `server/src/realtime.ts`.
