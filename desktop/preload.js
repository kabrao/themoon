// Runs inside the TheMoon page. Only exposes a tiny, safe API (no Node access).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('themoonDesktop', {
  isDesktop: true,
  platform: process.platform,
  setBadge: (count) => ipcRenderer.send('app:badge', Number(count) || 0),
  changeServer: () => ipcRenderer.send('app:change-server'),
});

// Only the local setup page (file://) gets the "pick a server" API.
if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('themoonSetup', {
    test: (url) => ipcRenderer.invoke('setup:test', String(url)),
    save: (origin) => ipcRenderer.send('setup:save', String(origin)),
  });
}
