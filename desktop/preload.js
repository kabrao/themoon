// Runs inside the TheMoon page. Only exposes a tiny, safe API (no Node access).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('themoonDesktop', {
  isDesktop: true,
  platform: process.platform,
  setBadge: (count) => ipcRenderer.send('app:badge', Number(count) || 0),
  changeServer: () => ipcRenderer.send('app:change-server'),
  // Push to talk outside the window: tell the app which key to watch (null = stop watching),
  // and get told when that one key goes down or up. Nothing else you type is ever sent here.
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
