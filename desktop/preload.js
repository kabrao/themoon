// Runs inside the TheMoon page. Only exposes a tiny, safe API (no Node access).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('themoonDesktop', {
  isDesktop: true,
  platform: process.platform,
  // Windows: the page is edge to edge and its top band is the title bar (the window buttons sit over its right end).
  titleBarOverlay: process.platform === 'win32',
  setTheme: (theme) => ipcRenderer.send('app:theme', String(theme)),
  setBadge: (count) => ipcRenderer.send('app:badge', Number(count) || 0),
  changeServer: () => ipcRenderer.send('app:change-server'),
  // Push to talk outside the window: tell the app which key to watch (null = stop watching),
  // and get told when that one key goes down or up. Nothing else you type is ever sent here.
  // App updates: the app downloads new versions in the background; the page shows "Restart to update".
  updates: {
    get: () => ipcRenderer.invoke('update:get'),
    check: () => ipcRenderer.send('update:check'),
    install: () => ipcRenderer.send('update:install'),
    onChange: (cb) => {
      const listener = (_e, status) => cb(status);
      ipcRenderer.on('update:status', listener);
      return () => ipcRenderer.removeListener('update:status', listener);
    },
  },
  // While you share a whole screen, leave TheMoon's own window out of it.
  // Resolves 'shielded' (left out), 'window' (one window is shared) or 'screen' (whole screen, TheMoon in it).
  captureShield: (on) => ipcRenderer.invoke('capture:shield', !!on),
  // Mute/deafen shortcuts outside the window, only while you're in a call.
  voiceHotkeys: {
    watch: (on) => ipcRenderer.send('hotkeys:watch', !!on),
    onPress: (cb) => {
      const listener = (_e, action) => cb(action === 'deafen' ? 'deafen' : 'mute');
      ipcRenderer.on('hotkeys:press', listener);
      return () => ipcRenderer.removeListener('hotkeys:press', listener);
    },
  },
  // What you're playing (Spotify, a YouTube video...), only while you've turned sharing on.
  // watch({ browsers }) starts, watch(null) stops. onChange gets the song or video, or null.
  activity: {
    watch: (opts) => ipcRenderer.send('activity:watch', opts ? { browsers: !!opts.browsers } : null),
    onChange: (cb) => {
      const listener = (_e, a) => cb(a && typeof a === 'object' ? a : null);
      ipcRenderer.on('activity:now', listener);
      return () => ipcRenderer.removeListener('activity:now', listener);
    },
    onError: (cb) => {
      const listener = (_e, why) => cb(String(why));
      ipcRenderer.on('activity:error', listener);
      return () => ipcRenderer.removeListener('activity:error', listener);
    },
  },
  // Watch together: a page from another site shown inside the call, sealed off from TheMoon.
  // TheMoon tells it where to sit and what to do; it reports what its video does.
  watch: {
    open: (url) => ipcRenderer.send('watch:open', String(url)),
    close: () => ipcRenderer.send('watch:close'),
    setBounds: (b) => ipcRenderer.send('watch:bounds', b ? { x: Number(b.x), y: Number(b.y), width: Number(b.width), height: Number(b.height) } : null),
    navigate: (url) => ipcRenderer.send('watch:navigate', String(url)),
    command: (c) => ipcRenderer.send('watch:cmd', { action: String(c && c.action), t: c && typeof c.t === 'number' ? c.t : undefined }),
    follow: (s) => ipcRenderer.send('watch:follow', { t: Number(s.t), paused: !!s.paused, rate: Number(s.rate), at: Number(s.at) }),
    reload: () => ipcRenderer.send('watch:reload'),
    fullScreen: (on) => ipcRenderer.send('watch:big', !!on),
    forgetSignIns: () => ipcRenderer.send('watch:forget'),
    onEvent: (cb) => {
      const listener = (_e, m) => cb(m && typeof m === 'object' ? m : null);
      ipcRenderer.on('watch:event', listener);
      return () => ipcRenderer.removeListener('watch:event', listener);
    },
  },
  globalPtt: {
    watch: (code) => ipcRenderer.send('ptt:watch', code == null ? null : String(code)),
    onChange: (cb) => {
      const listener = (_e, down) => cb(!!down);
      ipcRenderer.on('ptt:state', listener);
      return () => ipcRenderer.removeListener('ptt:state', listener);
    },
  },
});

// Only the local setup page (file://) gets the "pick a server" API.
if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('themoonSetup', {
    test: (url) => ipcRenderer.invoke('setup:test', String(url)),
    save: (origin) => ipcRenderer.send('setup:save', String(origin)),
  });
}
