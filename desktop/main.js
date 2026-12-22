// TheMoon desktop app: a secure window around your TheMoon server, plus a screen-share picker,
// tray icon, unread badge and start-on-login.
const { app, BrowserWindow, Menu, Tray, desktopCapturer, ipcMain, nativeImage, net, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { setupGlobalPtt } = require('./ptt');
const { setupVoiceHotkeys } = require('./hotkeys');
const { setupActivity } = require('./activity');
const { setupUpdates } = require('./updates');
const { setupWatch } = require('./watch');

const APP_ID = 'app.themoon.desktop';
const CONFIG_FILE = () => path.join(app.getPath('userData'), 'config.json');

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8'));
  } catch {
    return {};
  }
}
function writeConfig(patch) {
  const next = { ...readConfig(), ...patch };
  fs.mkdirSync(path.dirname(CONFIG_FILE()), { recursive: true });
  fs.writeFileSync(CONFIG_FILE(), JSON.stringify(next, null, 2));
  return next;
}

/** The server's origin, e.g. https://themoon.duckdns.org (null until set up). */
function serverOrigin() {
  const raw = readConfig().server || process.env.THEMOON_URL;
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) return null;
    return u.origin;
  } catch {
    return null;
  }
}

if (process.platform === 'linux') {
  // Screen sharing on Wayland (Hyprland, GNOME, KDE) goes through PipeWire.
  app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer');
}
app.setAppUserModelId(APP_ID);

let win = null;
let tray = null;
let quitting = false;
let globalPtt = null;
let voiceHotkeys = null;
let activityWatch = null;
let watchTogether = null;
/** Was the last picked share a whole screen (not one window)? */
let lastShareWasScreen = false;
/** Was it TheMoon's own window? */
let lastShareIsSelf = false;

/**
 * While you share a whole screen, keep TheMoon's own window out of the picture (Windows 10 2004+
 * leaves it out of every capture; friends see what's behind it). Without this, the preview of your
 * own stream is on the screen being shared, so it films itself over and over: a hall of mirrors
 * that eats the upload and slowly turns green in full screen.
 */
function setCaptureShield(on) {
  const want = !!on && lastShareWasScreen && process.platform === 'win32';
  if (win && !win.isDestroyed()) {
    try {
      win.setContentProtection(want);
    } catch (err) {
      console.warn('capture shield failed', err);
      return lastShareWasScreen || lastShareIsSelf ? 'screen' : 'window';
    }
  }
  // 'shielded': TheMoon is left out; 'window': one window is shared; 'screen': a whole screen, TheMoon included
  return want ? 'shielded' : lastShareWasScreen || lastShareIsSelf ? 'screen' : 'window';
}

/** Let go of push to talk, the mute/deafen shortcuts and the capture shield (the page that wanted them is gone). */
function stopKeyWatchers() {
  if (globalPtt) globalPtt.stop();
  if (voiceHotkeys) voiceHotkeys.stop();
  if (activityWatch) activityWatch.stop();
  setCaptureShield(false);
}
let updates = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function loadApp() {
  const origin = serverOrigin();
  if (origin) win.loadURL(`${origin}/channels/@me`);
  else win.loadFile(path.join(__dirname, 'setup.html'));
}

const OVERLAY_TITLE_BAR = process.platform === 'win32';
const TITLE_BAR_HEIGHT = 52;
// The window buttons' colors, matched to the top band of the page in each theme
// (night: Cinematic night, luxe: Quiet luxury, simple: Simple).
const TITLE_BAR_COLORS = {
  night: { color: '#04060c', symbolColor: '#e6e8ee' },
  luxe: { color: '#0b0a08', symbolColor: '#f0ebe1' },
  simple: { color: '#e9e9f3', symbolColor: '#14152a' },
};

function createWindow() {
  const bounds = readConfig().bounds || {};
  win = new BrowserWindow({
    width: bounds.width || 1280,
    height: bounds.height || 800,
    x: bounds.x,
    y: bounds.y,
    minWidth: 940,
    minHeight: 560,
    backgroundColor: '#04060c',
    title: 'TheMoon',
    // On Windows the page runs edge to edge: no grey frame or title bar. The page's own top band is
    // the title bar (you drag the window by it), and Windows draws its buttons over its right end.
    ...(OVERLAY_TITLE_BAR ? { titleBarStyle: 'hidden', titleBarOverlay: { ...TITLE_BAR_COLORS.night, height: TITLE_BAR_HEIGHT } } : {}),
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
      backgroundThrottling: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  loadApp();

  // Links to other sites open in the normal browser; the window only ever shows your server.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    const origin = serverOrigin();
    if (url.startsWith('file://')) return;
    if (origin && new URL(url).origin === origin) return;
    e.preventDefault();
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (isMain && code !== -3) {
      win.loadFile(path.join(__dirname, 'setup.html'), { query: { error: `Couldn't load ${url} (${desc}).` } });
    }
  });

  win.on('close', (e) => {
    const [width, height] = win.getSize();
    const [x, y] = win.getPosition();
    writeConfig({ bounds: { width, height, x, y } });
    if (!quitting && readConfig().closeToTray !== false) {
      e.preventDefault();
      win.hide();
    }
  });
  // The app has no menu bar, so wire the usual browser reload keys by hand:
  // F5 / Ctrl+R reload, Ctrl+F5 / Ctrl+Shift+R reload and clear the cache (gets the newest website).
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const key = String(input.key || '').toLowerCase();
    const ctrl = input.control || input.meta;
    const hard = (key === 'f5' && ctrl) || (key === 'r' && ctrl && input.shift);
    const soft = !hard && ((key === 'f5' && !input.alt) || (key === 'r' && ctrl && !input.alt));
    if (!hard && !soft) return;
    e.preventDefault();
    if (hard) {
      void win.webContents.session.clearCache().finally(() => win && !win.isDestroyed() && win.webContents.reloadIgnoringCache());
    } else {
      win.webContents.reload();
    }
  });

  // A reload or a new page means nobody is listening for push to talk or the shortcuts any more.
  win.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      stopKeyWatchers();
      if (watchTogether) watchTogether.reset();
    }
  });
  win.webContents.on('render-process-gone', () => {
    stopKeyWatchers();
    if (watchTogether) watchTogether.reset();
  });
  win.on('closed', () => {
    if (globalPtt) globalPtt.stop();
    if (voiceHotkeys) voiceHotkeys.stop();
    if (activityWatch) activityWatch.stop();
    if (watchTogether) watchTogether.reset();
    win = null;
  });
}

// ---------------------------------------------------------------- permissions

/** Is this URL on your TheMoon server? With e (an IPC message), also: did it come from TheMoon's own window? */
function isServerUrl(u, e) {
  if (e && (!win || win.isDestroyed() || e.sender !== win.webContents)) return false;
  try {
    return !!serverOrigin() && new URL(u).origin === serverOrigin();
  } catch {
    return false;
  }
}

const ALLOWED = new Set(['media', 'notifications', 'fullscreen', 'clipboard-sanitized-write', 'display-capture', 'speaker-selection']);

function setupPermissions() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(ALLOWED.has(permission) && isServerUrl(details.requestingUrl || wc.getURL()));
  });
  ses.setPermissionCheckHandler((wc, permission, origin) => ALLOWED.has(permission) && isServerUrl(origin || (wc && wc.getURL()) || ''));

  // The server moved to a new address and the old one answers with a permanent redirect
  // (OLD_DOMAINS in the server's .env). Remember the new address for good. Otherwise the
  // window ends up on the new address while the app still trusts only the old one, and the
  // mic, camera and screen share are all refused.
  ses.webRequest.onBeforeRedirect({ urls: ['https://*/*'] }, (details) => {
    if (details.resourceType !== 'mainFrame') return;
    if (details.statusCode !== 301 && details.statusCode !== 308) return;
    try {
      const from = new URL(details.url).origin;
      const to = new URL(details.redirectURL);
      if (from === serverOrigin() && to.protocol === 'https:' && to.origin !== from) writeConfig({ server: to.origin });
    } catch {
      /* ignore */
    }
  });

  // Screen sharing: show our own picker with live thumbnails.
  ses.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      if (!isServerUrl(request.securityOrigin || request.frame?.url || '')) return callback({});
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true });
      if (!sources.length) return callback({});
      // On Wayland the system dialog already asked, and there's exactly one source.
      const chosen = sources.length === 1 ? { id: sources[0].id, audio: true } : await pickSource(sources);
      if (!chosen) return callback({});
      const source = sources.find((s) => s.id === chosen.id);
      if (!source) return callback({});
      lastShareWasScreen = source.id.startsWith('screen:');
      // Sharing TheMoon's own window: it would film its own preview, and it can't be hidden from itself.
      lastShareIsSelf = !!win && !win.isDestroyed() && source.id === win.getMediaSourceId();
      const streams = { video: source };
      // Windows can capture system sound. (macOS and Linux can't do this through Electron.)
      if (chosen.audio && process.platform === 'win32') streams.audio = 'loopback';
      callback(streams);
    } catch (err) {
      console.error('screen share picker failed', err);
      callback({});
    }
  });
}

function pickSource(sources) {
  return new Promise((resolve) => {
    const picker = new BrowserWindow({
      width: 760,
      height: 560,
      parent: win || undefined,
      modal: !!win,
      resizable: false,
      minimizable: false,
      maximizable: false,
      title: 'Share your screen',
      backgroundColor: '#0e1120',
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'picker-preload.js'), contextIsolation: true, sandbox: true },
    });
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      ipcMain.removeHandler('picker:sources');
      ipcMain.removeAllListeners('picker:choose');
      if (!picker.isDestroyed()) picker.close();
      resolve(v);
    };
    ipcMain.handle('picker:sources', () =>
      sources.map((s) => ({
        id: s.id,
        name: s.name,
        kind: s.id.startsWith('screen') ? 'screen' : 'window',
        thumbnail: s.thumbnail.toDataURL(),
        icon: s.appIcon ? s.appIcon.toDataURL() : null,
      })),
    );
    ipcMain.on('picker:choose', (_e, choice) => finish(choice && typeof choice.id === 'string' ? choice : null));
    picker.on('closed', () => finish(null));
    picker.loadFile(path.join(__dirname, 'picker.html'), { query: { platform: process.platform } });
  });
}

// ---------------------------------------------------------------- IPC from the web app

// The page tells us its theme, so the window buttons match it.
ipcMain.on('app:theme', (e, theme) => {
  if (!OVERLAY_TITLE_BAR || !win || win.isDestroyed() || e.sender !== win.webContents) return;
  // anything else (like the old "signal") is Cinematic night
  const colors = Object.hasOwn(TITLE_BAR_COLORS, theme) ? TITLE_BAR_COLORS[theme] : TITLE_BAR_COLORS.night;
  try {
    win.setTitleBarOverlay({ ...colors, height: TITLE_BAR_HEIGHT });
  } catch {
    /* older Windows builds */
  }
});

// Only TheMoon's own page in the main window may use these.
const fromAppPage = (e) => !!win && !win.isDestroyed() && e.sender === win.webContents && isServerUrl(e.senderFrame?.url || '');

ipcMain.on('app:badge', (e, count) => {
  if (!fromAppPage(e)) return;
  const n = Math.max(0, Math.min(999, Number(count) || 0));
  if (process.platform === 'win32' && win) {
    if (n > 0) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="15" fill="#ef6474"/><text x="16" y="21" font-family="Segoe UI, Arial" font-size="${n > 9 ? 14 : 18}" font-weight="700" fill="#fff" text-anchor="middle">${n > 99 ? '99+' : n}</text></svg>`;
      win.setOverlayIcon(nativeImage.createFromDataURL('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')), `${n} unread`);
    } else win.setOverlayIcon(null, '');
  } else {
    app.setBadgeCount(n);
  }
  if (n > 0 && win && !win.isFocused()) win.flashFrame(true);
});

function changeServer() {
  writeConfig({ server: null });
  if (win) win.loadFile(path.join(__dirname, 'setup.html'));
}
ipcMain.on('app:change-server', (e) => {
  if (fromAppPage(e)) changeServer();
});

const fromSetupPage = (e) => String(e.senderFrame?.url || '').startsWith('file://');

ipcMain.handle('setup:test', async (e, raw) => {
  if (!fromSetupPage(e)) return { ok: false, error: 'Not allowed.' };
  let url;
  try {
    url = new URL(String(raw).trim().includes('://') ? String(raw).trim() : `https://${String(raw).trim()}`);
  } catch {
    return { ok: false, error: 'That doesn’t look like an address.' };
  }
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    return { ok: false, error: 'The address has to start with https:// (voice and video need it).' };
  }
  try {
    const res = await net.fetch(`${url.origin}/api/config`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { ok: false, error: `The server answered with an error (${res.status}).` };
    const cfg = await res.json();
    if (!cfg || typeof cfg.appName !== 'string') return { ok: false, error: 'That isn’t a TheMoon server.' };
    return { ok: true, origin: url.origin, appName: cfg.appName };
  } catch (err) {
    return { ok: false, error: `Couldn’t reach it: ${err.message || err}` };
  }
});

ipcMain.on('setup:save', (e, origin) => {
  if (!fromSetupPage(e)) return;
  try {
    const u = new URL(origin);
    writeConfig({ server: u.origin });
    loadApp();
  } catch {
    /* ignore */
  }
});

// ---------------------------------------------------------------- tray

function buildTrayMenu() {
  const cfg = readConfig();
  const loginSupported = process.platform === 'win32' || process.platform === 'darwin';
  return Menu.buildFromTemplate([
    { label: 'Open TheMoon', click: showWindow },
    { type: 'separator' },
    {
      label: 'Close button hides to tray',
      type: 'checkbox',
      checked: cfg.closeToTray !== false,
      click: (item) => writeConfig({ closeToTray: item.checked }),
    },
    ...(loginSupported
      ? [
          {
            label: 'Start when I log in',
            type: 'checkbox',
            checked: app.getLoginItemSettings().openAtLogin,
            click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] }),
          },
        ]
      : []),
    { label: 'Change server…', click: changeServer },
    updates && updates.status().state === 'ready'
      ? { label: `Restart to update (${updates.status().version})`, click: () => updates.install() }
      : { label: `Check for updates (you have ${app.getVersion()})`, click: () => updates && updates.check() },
    { label: 'Reload', click: () => win && win.webContents.reload() },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        quitting = true;
        app.quit();
      },
    },
  ]);
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'tray.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: 22, height: 22 }) : icon);
  tray.setToolTip('TheMoon');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', showWindow);
  tray.on('right-click', () => tray.setContextMenu(buildTrayMenu()));
}

// ---------------------------------------------------------------- lifecycle

app.whenReady().then(() => {
  setupPermissions();
  globalPtt = setupGlobalPtt(ipcMain, () => win, isServerUrl);
  voiceHotkeys = setupVoiceHotkeys(ipcMain, () => win, isServerUrl);
  activityWatch = setupActivity(ipcMain, () => win, isServerUrl);
  watchTogether = setupWatch(ipcMain, () => win, isServerUrl);
  ipcMain.handle('capture:shield', (e, on) => (isServerUrl(e.senderFrame?.url || '', e) ? setCaptureShield(on) : 'screen'));
  updates = setupUpdates({
    getWindow: () => win,
    serverOrigin,
    isServerUrl,
    beforeQuit: () => {
      quitting = true;
      if (globalPtt) globalPtt.stop();
      if (voiceHotkeys) voiceHotkeys.stop();
      if (activityWatch) activityWatch.stop();
    },
  });
  Menu.setApplicationMenu(null);
  createWindow();
  if (process.argv.includes('--hidden') && win) win.once('ready-to-show', () => win.hide());
  try {
    createTray();
  } catch (err) {
    console.warn('tray unavailable', err);
  }
  app.on('activate', showWindow);
});

app.on('before-quit', () => {
  quitting = true;
  if (globalPtt) globalPtt.stop();
  if (voiceHotkeys) voiceHotkeys.stop();
  if (activityWatch) activityWatch.stop();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Block any other webContents from being created with Node access, just in case.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (e) => e.preventDefault());
});
