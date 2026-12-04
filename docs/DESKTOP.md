# The desktop app

The desktop app is the same TheMoon you get in the browser, in its own window, plus:

- a tray icon, and it can keep running when you close the window
- an unread badge on the taskbar icon
- "Start when I log in"
- its own screen share picker, and on Windows you can share your computer's sound with your screen

It doesn't contain any server. The first time you open it, it asks for your server's address (like `themoon.duckdns.org`). To switch servers later, right-click the tray icon and pick **Change server…**.

## Windows

**The quick way:** unzip `TheMoon-1.0.0-win-x64.zip` somewhere that stays put (like `Documents\TheMoon`) and run `TheMoon.exe`. Right-click it → **Send to → Desktop (create shortcut)** if you want a shortcut.

Windows may say **"Windows protected your PC"** the first time. That's because the app isn't signed with a paid certificate. Click **More info → Run anyway**.

**A real installer (.exe)**, if you want one with a Start menu entry and an uninstaller. You need Node.js 22 or newer on Windows:

```powershell
cd themoon\desktop
npm ci
npm run dist:win
```

The installer ends up in `desktop\dist\`. You can also let GitHub build it for you: push the project to a GitHub repo, open the **Actions** tab, pick **Desktop app** and click **Run workflow**. The installer and the Linux AppImage show up under **Artifacts** when it's done.

## Linux (Arch, Hyprland and friends)

```bash
chmod +x TheMoon-1.0.0-linux-x86_64.AppImage
./TheMoon-1.0.0-linux-x86_64.AppImage
```

On Arch, AppImages need FUSE 2: `sudo pacman -S fuse2`.

Screen sharing on Wayland goes through the desktop portal, so you get your desktop's own "pick a screen" dialog. On Hyprland that's `xdg-desktop-portal-hyprland` with PipeWire running, which most Hyprland setups already have.

To build it yourself: `cd desktop && npm ci && npm run dist:linux`.

## Good to know

- **Push to talk** works even when TheMoon isn't the focused window (in a game, for example). The app only watches your push-to-talk key, and only while you're in a voice channel with push to talk on. In the browser it only works while the tab is focused. On Linux under Wayland (Hyprland, GNOME), apps can't see keys pressed in other windows, so there it only works while the window is focused.
- **Sharing your computer's sound** with screen share works on Windows only. On Linux and Mac, Electron can't capture system audio.
- The app only gives mic, camera and screen permissions to your TheMoon server, not to any other site.
- **Friends on Mac** can use the website in Chrome or Safari, which does everything the app does except the tray and badge.
