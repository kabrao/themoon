// Push to talk that keeps working while TheMoon isn't the focused window (in a game, say).
//
// Electron's globalShortcut only tells you when a key goes down, never when it comes back up,
// so it can't do push to talk. uiohook-napi hooks the keyboard and mouse at the OS level instead.
//
// Privacy: the hook only runs while you're in a voice channel with push to talk on, and the only
// thing ever sent to the web page is "your push-to-talk key went down/up". Nothing else you type
// leaves this file.

let uiohook = null;
let UiohookKey = null;
try {
  ({ uIOhook: uiohook, UiohookKey } = require('uiohook-napi'));
} catch (err) {
  console.warn('global push to talk unavailable:', err && err.message);
}

/** KeyboardEvent.code (what the web app stores) -> uiohook key name */
function keyName(code) {
  let m;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
  if ((m = /^Digit([0-9])$/.exec(code))) return m[1];
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  if (/^Numpad([0-9]|Multiply|Add|Subtract|Decimal|Divide|Enter)$/.test(code)) return code;
  const map = {
    ControlLeft: 'Ctrl',
    ControlRight: 'CtrlRight',
    ShiftLeft: 'Shift',
    ShiftRight: 'ShiftRight',
    AltLeft: 'Alt',
    AltRight: 'AltRight',
    MetaLeft: 'Meta',
    MetaRight: 'MetaRight',
  };
  if (map[code]) return map[code];
  const same = [
    'Backquote', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'Semicolon', 'Quote', 'Comma', 'Period', 'Slash',
    'Space', 'Tab', 'CapsLock', 'Escape', 'Enter', 'Backspace', 'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'NumLock', 'ScrollLock', 'PrintScreen',
  ];
  return same.includes(code) ? code : null;
}

/** Browser mouse button numbers -> uiohook's (1 left, 2 right, 3 middle, 4 back, 5 forward) */
const MOUSE = { 0: 1, 1: 3, 2: 2, 3: 4, 4: 5 };

/** What to listen for, e.g. { type: 'key', keycode: 41 } or { type: 'mouse', button: 4 } */
function parse(code) {
  if (typeof code !== 'string' || code.length > 40) return null;
  const mouse = /^Mouse(\d)$/.exec(code);
  if (mouse) return MOUSE[mouse[1]] ? { type: 'mouse', button: MOUSE[mouse[1]] } : null;
  const name = keyName(code);
  if (!name || !UiohookKey || UiohookKey[name] == null) return null;
  const keycodes = [UiohookKey[name]];
  // With Num Lock off, numpad digits arrive as arrows/home/etc.
  const numpadAlt = { Numpad0: 'NumpadInsert', Numpad1: 'NumpadEnd', Numpad2: 'NumpadArrowDown', Numpad3: 'NumpadPageDown', Numpad4: 'NumpadArrowLeft', Numpad6: 'NumpadArrowRight', Numpad7: 'NumpadHome', Numpad8: 'NumpadArrowUp', Numpad9: 'NumpadPageUp', NumpadDecimal: 'NumpadDelete' };
  if (numpadAlt[name] && UiohookKey[numpadAlt[name]] != null) keycodes.push(UiohookKey[numpadAlt[name]]);
  return { type: 'key', keycodes };
}

function setupGlobalPtt(ipcMain, getWin, isServerUrl) {
  let target = null;
  let running = false;
  let held = false;

  const send = (down) => {
    if (held === down) return; // ignore key repeat
    held = down;
    const win = getWin();
    // The page decides what to do with it (e.g. it ignores the key while you're typing in a box).
    if (win && !win.isDestroyed()) win.webContents.send('ptt:state', down);
  };

  const onKey = (down) => (e) => {
    if (target && target.type === 'key' && target.keycodes.includes(e.keycode)) send(down);
  };
  const onMouse = (down) => (e) => {
    if (target && target.type === 'mouse' && e.button === target.button) send(down);
  };

  if (uiohook) {
    uiohook.on('keydown', onKey(true));
    uiohook.on('keyup', onKey(false));
    uiohook.on('mousedown', onMouse(true));
    uiohook.on('mouseup', onMouse(false));
  }

  const stop = () => {
    if (held) send(false);
    target = null;
    if (running) {
      try {
        uiohook.stop();
      } catch (err) {
        console.warn('push to talk hook stop failed', err);
      }
      running = false;
    }
  };

  ipcMain.on('ptt:watch', (e, code) => {
    if (!isServerUrl(e.senderFrame?.url || '', e)) return;
    if (!uiohook || code == null) return stop();
    const next = parse(code);
    if (!next) return stop();
    if (held) send(false);
    target = next;
    if (!running) {
      try {
        uiohook.start();
        running = true;
      } catch (err) {
        console.warn('push to talk hook failed to start', err);
        target = null;
      }
    }
  });

  return { available: !!uiohook, stop };
}

module.exports = { setupGlobalPtt };
