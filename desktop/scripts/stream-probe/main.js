// TheMoon stream probe: shares this screen to the real voice server with the app's own settings,
// watches it back from a second connection, and writes results.json. Touches nothing else.
// 1) On the server: docker compose exec -T app node --input-type=module < make-tokens.mjs > tokens.json
//    (two 15-minute tokens for a throwaway room; never commit tokens.json)
// 2) On the PC: <desktop>/node_modules/electron/dist/electron.exe <this folder>
const { app, BrowserWindow, desktopCapturer, session, screen, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

app.whenReady().then(async () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'tokens.json'), 'utf8'));
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    const primary = String(screen.getPrimaryDisplay().id);
    cb({ video: sources.find((s) => s.display_id === primary) || sources[0] });
  });
  const out = { electron: process.versions.electron, chrome: process.versions.chrome, started: new Date().toISOString() };
  const d = screen.getPrimaryDisplay();
  out.display = { w: d.size.width, h: d.size.height, scale: d.scaleFactor };
  const win = new BrowserWindow({ x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, frame: false, alwaysOnTop: true, backgroundColor: '#000', webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false } });
  ipcMain.handle('config', () => ({ url: cfg.url, tokens: cfg.tokens, secs: cfg.secs }));
  ipcMain.on('progress', (_e, msg) => console.log(msg));
  ipcMain.once('done', (_e, results) => {
    out.results = results;
    fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(out, null, 2));
    console.log('DONE, wrote results.json');
    app.quit();
  });
  win.loadFile(path.join(__dirname, 'index.html'));
});
