// TheMoon encoder probe: which video encoders really work for screen share on this PC.
// Run with Electron 45 (same Chromium as the TheMoon desktop app): electron.exe <this folder>
// Writes results.json next to this file, then quits. Touches nothing else.
const { app, BrowserWindow, desktopCapturer, session, screen, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

app.whenReady().then(async () => {
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    const primary = String(screen.getPrimaryDisplay().id);
    cb({ video: sources.find((s) => s.display_id === primary) || sources[0] });
  });
  const gpu = await app.getGPUInfo('complete').catch((e) => ({ error: String(e) }));
  const out = { electron: process.versions.electron, chrome: process.versions.chrome, gpuFeatures: app.getGPUFeatureStatus(), gpuDevices: gpu.gpuDevice, videoEncode: gpu.videoEncodeAcceleratorSupportedProfile || gpu.auxAttributes?.videoEncodeAcceleratorSupportedProfile };
  const d = screen.getPrimaryDisplay();
  const win = new BrowserWindow({ x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, frame: false, alwaysOnTop: true, backgroundColor: '#000', webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false } });
  ipcMain.on('progress', (_e, msg) => console.log(msg));
  ipcMain.once('done', (_e, results) => {
    out.results = results;
    fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(out, null, 2));
    console.log('DONE, wrote results.json');
    app.quit();
  });
  win.loadFile(path.join(__dirname, 'index.html'));
});
