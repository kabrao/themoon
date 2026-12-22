// "What you're playing": reads the system's now playing (the media panel by the volume on Windows,
// MPRIS on Linux) and tells the page when it changes. Only runs while the person has turned sharing
// on in settings; nothing is read or sent otherwise. Browser media (a YouTube video, any other site)
// is only included when they also turned on "Browsers", because Windows doesn't say which site it is.
const { spawn, execFile } = require('child_process');

const POLL_SECONDS = 5;

// Windows: PowerShell can reach the WinRT media API (GlobalSystemMediaTransportControlsSessionManager)
// without a native module. It prints one JSON line every few seconds: the sessions that are playing,
// plus browser window titles (to tell a YouTube tab from other sites).
const WIN_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, [Type]$type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); if (-not $t.Wait(5000)) { return $null }; $t.Result }
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
if (-not $mgr) { [Console]::Out.WriteLine('{"error":"unavailable"}'); exit }
while ($true) {
  $list = New-Object System.Collections.ArrayList
  $browser = $false
  foreach ($s in $mgr.GetSessions()) {
    if ([string]$s.GetPlaybackInfo().PlaybackStatus -ne 'Playing') { continue }
    $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    if (-not $p) { continue }
    $app = [string]$s.SourceAppUserModelId
    if ($app -match '(?i)chrome|msedge|firefox|brave|opera|vivaldi|308046B0AF4A39CB') { $browser = $true }
    $null = $list.Add(@{ app = $app; title = [string]$p.Title; artist = [string]$p.Artist; album = [string]$p.AlbumTitle })
  }
  $titles = New-Object System.Collections.ArrayList
  if ($browser) {
    foreach ($w in (Get-Process -Name chrome, msedge, firefox, brave, opera, vivaldi | Where-Object { $_.MainWindowTitle })) { $null = $titles.Add([string]$w.MainWindowTitle) }
  }
  [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 3 @{ sessions = $list.ToArray(); windows = $titles.ToArray() }))
  [Console]::Out.Flush()
  Start-Sleep -Seconds ${POLL_SECONDS}
}
`;

const BROWSERS = [
  [/msedge/i, 'Edge'],
  [/chromium/i, 'Chromium'],
  [/chrome/i, 'Chrome'],
  // Windows names Firefox by a hash of its install folder; the usual one is 308046B0AF4A39CB.
  [/firefox|308046B0AF4A39CB/i, 'Firefox'],
  [/plasma-browser-integration/i, 'a browser'],
  [/brave/i, 'Brave'],
  [/opera/i, 'Opera'],
  [/vivaldi/i, 'Vivaldi'],
];
const APPS = [
  [/spotify/i, 'Spotify'],
  [/applemusic|itunes/i, 'Apple Music'],
  [/zunemusic|zunevideo|mediaplayer/i, 'Media Player'],
  [/vlc/i, 'VLC'],
  [/\bmpv\b/i, 'mpv'],
  [/foobar/i, 'foobar2000'],
  [/musicbee/i, 'MusicBee'],
  [/aimp/i, 'AIMP'],
  [/deezer/i, 'Deezer'],
  [/tidal/i, 'TIDAL'],
  [/soundcloud/i, 'SoundCloud'],
  [/amazon/i, 'Amazon Music'],
];

const match = (list, id) => (list.find(([re]) => re.test(id)) || [])[1];

/**
 * Turns one playing session into what friends see, or null to leave it out.
 * windows: browser window titles, e.g. "(2) Some video - YouTube - Google Chrome".
 */
function describe(s, windows, opts) {
  const title = String(s.title || '').trim();
  if (!title) return null;
  const by = String(s.artist || '').trim();
  const browser = match(BROWSERS, s.app);
  if (browser) {
    if (!opts.browsers) return null;
    const win = windows.find((w) => w.includes(title)) || '';
    if (/YouTube Music/i.test(win)) return { kind: 'listening', title, by: by.replace(/ - Topic$/, ''), source: 'YouTube Music' };
    if (/YouTube/i.test(win)) return { kind: 'watching', title, by, source: 'YouTube' };
    if (/SoundCloud/i.test(win)) return { kind: 'listening', title, by, source: 'SoundCloud' };
    if (/Spotify/i.test(win)) return { kind: 'listening', title, by, source: 'Spotify' };
    return { kind: by ? 'listening' : 'watching', title, by, source: browser };
  }
  // Only players we know. Anything else (another browser, a chat app's voice note, TheMoon itself,
  // a phone linked through KDE Connect) could be private, so it's left out.
  const app = match(APPS, s.app);
  if (!app) return null;
  return { kind: /video/i.test(s.app) ? 'watching' : 'listening', title, by, source: app };
}

/** Picks one thing to show: a music app beats a browser tab. */
function pick(sessions, windows, opts) {
  const all = sessions.map((s) => ({ s, a: describe(s, windows, opts) })).filter((x) => x.a);
  const app = all.find((x) => !match(BROWSERS, x.s.app));
  return (app || all[0] || {}).a || null;
}

function startWindows(onSessions, onError) {
  const encoded = Buffer.from(WIN_SCRIPT, 'utf16le').toString('base64');
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  let buf = '';
  let stopped = false;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    if (stopped) return;
    buf += chunk;
    if (buf.length > 1_000_000) buf = '';
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('{')) continue;
      try {
        const j = JSON.parse(line);
        if (stopped) return;
        if (j.error) return onError(j.error);
        onSessions(arr(j.sessions), arr(j.windows).map(String));
      } catch {
        /* half a line or odd output: skip it */
      }
    }
  });
  child.on('error', () => !stopped && onError('unavailable'));
  child.on('exit', (code) => {
    if (!stopped && code !== null && code !== 0) onError('stopped');
  });
  return () => {
    stopped = true;
    child.kill();
  };
}

// PowerShell's ConvertTo-Json turns a one-item array into the item itself.
const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);

// Linux: playerctl talks to every MPRIS player (Spotify, browsers, mpv, VLC...).
function startLinux(onSessions, onError) {
  let stopped = false;
  let timer = null;
  const fmt = '{{playerName}}\t{{status}}\t{{xesam:title}}\t{{xesam:artist}}\t{{xesam:url}}';
  const tick = () => {
    execFile('playerctl', ['-a', 'metadata', '--format', fmt], { timeout: 4000 }, (err, out) => {
      if (stopped) return;
      if (err && err.code === 'ENOENT') return onError('playerctl');
      const sessions = [];
      const windows = [];
      for (const line of String(out || '').split('\n')) {
        const [player, status, title, artist, url] = line.split('\t');
        if (status !== 'Playing' || !title) continue;
        sessions.push({ app: player, title, artist });
        // Browsers often give the page address; turn it into a "window title" describe() understands.
        if (url && /music\.youtube\.com/.test(url)) windows.push(`${title} - YouTube Music`);
        else if (url && /youtube\.com|youtu\.be/.test(url)) windows.push(`${title} - YouTube`);
        else if (url && /soundcloud\.com/.test(url)) windows.push(`${title} - SoundCloud`);
      }
      onSessions(sessions, windows);
      timer = setTimeout(tick, POLL_SECONDS * 1000);
    });
  };
  tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

function setupActivity(ipcMain, getWin, isServerUrl) {
  let stop = null;
  let opts = { browsers: false };
  let last = 'none';
  let sessions = [];
  let windows = [];

  const send = (channel, value) => {
    const win = getWin();
    if (win && !win.isDestroyed()) win.webContents.send(channel, value);
  };
  const update = () => {
    const a = pick(sessions, windows, opts);
    const key = a ? JSON.stringify(a) : 'none';
    if (key === last) return;
    last = key;
    send('activity:now', a);
  };
  const end = () => {
    if (stop) stop();
    stop = null;
    sessions = [];
    windows = [];
    last = 'none';
  };

  ipcMain.on('activity:watch', (e, want) => {
    if (!isServerUrl(e.senderFrame?.url || '', e)) return;
    if (!want || typeof want !== 'object') return end();
    opts = { browsers: want.browsers === true };
    if (stop) {
      // Already watching: a changed switch applies to what's playing right now.
      last = 'changed';
      return update();
    }
    const onSessions = (s, w) => {
      sessions = s;
      windows = w;
      update();
    };
    const onError = (why) => {
      end();
      send('activity:error', String(why));
    };
    if (process.platform === 'win32') stop = startWindows(onSessions, onError);
    else if (process.platform === 'linux') stop = startLinux(onSessions, onError);
    else send('activity:error', 'unsupported');
  });

  return { stop: end };
}

module.exports = { setupActivity, describe, pick };
