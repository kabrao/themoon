const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('probe', { config: () => ipcRenderer.invoke('config'), progress: (m) => ipcRenderer.send('progress', String(m)), done: (r) => ipcRenderer.send('done', r) });
