// Updates for the desktop app, Discord style: check the server for a new version, download it in the
// background, then show "Restart to update" inside the app. The update files live on your own TheMoon
// server at /downloads/desktop (scripts/release.sh puts them there), so no GitHub token is needed.
const { app, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const CHECK_EVERY_MS = 2 * 60 * 60 * 1000; // every 2 hours, plus once at startup

/**
 * @param {{ getWindow: () => Electron.BrowserWindow | null, serverOrigin: () => string | null,
 *           isServerUrl: (u: string, e?: Electron.IpcMainEvent) => boolean, beforeQuit: () => void }} opts
 */
function setupUpdates({ getWindow, serverOrigin, isServerUrl, beforeQuit }) {
  // What the app tells the page. state: idle | checking | downloading | ready | manual | error
  let status = { state: 'idle', current: app.getVersion(), version: null, percent: 0, downloadUrl: null };
  const set = (patch) => {
    status = { ...status, ...patch };
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('update:status', status);
  };

  const feedUrl = () => {
    const origin = serverOrigin();
    return origin ? `${origin}/downloads/desktop` : null;
  };

  // Only the installed Windows app and the Linux AppImage can update themselves. The zip/portable copy (and dev runs) get a
  // "Download" button instead, which opens the installer in the browser.
  // On Linux, the AppImage can replace itself (APPIMAGE is set when it runs as one).
  const installed =
    app.isPackaged &&
    ((process.platform === 'win32' &&
      fs.existsSync(path.join(path.dirname(process.execPath), `Uninstall ${app.getName()}.exe`))) ||
      (process.platform === 'linux' && Boolean(process.env.APPIMAGE)));

  let updater = null;
  if (installed) {
    try {
      updater = require('electron-updater').autoUpdater;
      updater.autoDownload = true;
      updater.autoInstallOnAppQuit = true;
      updater.logger = null;
      updater.on('checking-for-update', () => set({ state: status.state === 'ready' ? 'ready' : 'checking' }));
      updater.on('update-available', (info) => set({ state: 'downloading', version: info.version, percent: 0 }));
      updater.on('update-not-available', () => set({ state: 'idle' }));
      updater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent || 0) }));
      updater.on('update-downloaded', (info) => set({ state: 'ready', version: info.version }));
      updater.on('error', (err) => {
        console.warn('update check failed', err && err.message);
        if (status.state !== 'ready') set({ state: 'error' });
      });
    } catch (err) {
      console.warn('updater unavailable', err);
      updater = null;
    }
  }

  /** For copies that can't update themselves: read latest.yml and offer the installer link. */
  async function checkManually(base) {
    const { net } = require('electron');
    const res = await net.fetch(`${base}/latest.yml`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!res.ok) return set({ state: 'idle' });
    const yml = await res.text();
    const version = (yml.match(/^version:\s*['"]?([^'"\s]+)/m) || [])[1];
    const file = (yml.match(/^path:\s*['"]?([^'"\n]+?)['"]?\s*$/m) || [])[1];
    if (version && file && isNewer(version, app.getVersion())) {
      set({ state: 'manual', version, downloadUrl: `${base}/${encodeURIComponent(file)}` });
    } else set({ state: 'idle' });
  }

  async function check() {
    const base = feedUrl();
    if (!base || !app.isPackaged) return;
    try {
      if (updater) {
        if (status.state === 'ready' || status.state === 'downloading') return;
        // one byte range per request: our server (express) can't answer several at once, and then
        // sends the whole installer, so every update was a full download instead of ~1 MB
        updater.setFeedURL({ provider: 'generic', url: base, useMultipleRangeRequest: false });
        await updater.checkForUpdates();
      } else if (process.platform === 'win32') {
        await checkManually(base);
      }
    } catch (err) {
      console.warn('update check failed', err && err.message);
    }
  }

  const fromServer = (e) => isServerUrl(String(e.senderFrame?.url || ''), e);
  ipcMain.handle('update:get', (e) => (fromServer(e) ? status : null));
  ipcMain.on('update:check', (e) => fromServer(e) && void check());
  ipcMain.on('update:install', (e) => {
    if (!fromServer(e) || !updater || status.state !== 'ready') return;
    beforeQuit();
    // Quietly install and start the new version.
    setImmediate(() => updater.quitAndInstall(true, true));
  });

  setTimeout(check, 10_000);
  setInterval(check, CHECK_EVERY_MS);

  return {
    check,
    status: () => status,
    install: () => {
      if (!updater || status.state !== 'ready') return;
      beforeQuit();
      setImmediate(() => updater.quitAndInstall(true, true));
    },
  };
}

/** Is version a newer than version b? (plain x.y.z numbers) */
function isNewer(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

module.exports = { setupUpdates };
