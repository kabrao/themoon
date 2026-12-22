// Mute and deafen shortcuts (Ctrl+Shift+M, Ctrl+Shift+D) that also work while you're in a game or
// another app. They're only taken while you're in a call with the setting on, so the same keys
// still do their usual job in other apps the rest of the time.
const { globalShortcut } = require('electron');

const KEYS = { 'CommandOrControl+Shift+M': 'mute', 'CommandOrControl+Shift+D': 'deafen' };

function setupVoiceHotkeys(ipcMain, getWin, isServerUrl) {
  let on = false;

  const stop = () => {
    if (!on) return;
    for (const accel of Object.keys(KEYS)) {
      try {
        globalShortcut.unregister(accel);
      } catch {
        /* not ours */
      }
    }
    on = false;
  };

  ipcMain.on('hotkeys:watch', (e, want) => {
    if (!isServerUrl(e.senderFrame?.url || '', e)) return;
    if (!want) return stop();
    if (on) return;
    on = true;
    for (const [accel, action] of Object.entries(KEYS)) {
      try {
        // false means another app already owns it; the page still handles it while TheMoon is focused
        globalShortcut.register(accel, () => {
          const win = getWin();
          if (win && !win.isDestroyed()) win.webContents.send('hotkeys:press', action);
        });
      } catch (err) {
        console.warn('voice shortcut failed', accel, err && err.message);
      }
    }
  });

  return { stop };
}

module.exports = { setupVoiceHotkeys };
