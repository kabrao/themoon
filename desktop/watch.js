// Watch together: a web page (an anime site, YouTube...) shown inside the call, where everyone's
// own copy plays in step. This file owns that page: it opens it sealed off from TheMoon, finds the
// video on it (also inside frames from other sites), and moves it when told to.
//
// The TheMoon page decides what to do (it talks to the server); this side only shows the page,
// reports what the video does, and obeys play / pause / jump / follow. Nothing from the watched
// site can reach TheMoon: it has its own memory-only session, no permissions, no pop-ups, no
// downloads, no way to leave the site it was opened on, and our small script in it runs in a
// separate world the site can't see.
'use strict';
const { WebContentsView, app, session } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

// "persist:": sign-ins (your own YouTube account, say) stay between runs, on this PC only, in a
// store of their own that TheMoon's page can't see. "Forget sign-ins" in the call clears it.
const PARTITION = 'persist:watch-together';

// The site a page belongs to: its host without "www.". Pages on the same host or under it
// (m.youtube.com under youtube.com) count as the same site; anything else is another site.
const hostOf = (u) => {
  try {
    return new URL(u).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};
const sameSite = (u, site) => {
  const h = hostOf(u);
  return !!h && !!site && (h === site || h.endsWith('.' + site) || site.endsWith('.' + h));
};
// Sign-in pages a site may send you to and back from (Google's for YouTube).
const isSignIn = (u) => {
  const h = hostOf(u);
  return h === 'google.com' || h.endsWith('.google.com') || h === 'accounts.youtube.com' || h === 'consent.youtube.com';
};
const isWeb = (u) => /^https?:\/\//i.test(String(u || ''));
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

let sealed = null;
function sealedSession() {
  if (sealed) return sealed;
  const ses = session.fromPartition(PARTITION);
  // nothing but the player's own full screen button
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen'));
  ses.setPermissionCheckHandler((_wc, perm) => perm === 'fullscreen');
  ses.setDevicePermissionHandler(() => false);
  ses.setDisplayMediaRequestHandler((_req, cb) => cb({}));
  ses.on('will-download', (e) => e.preventDefault());
  ses.on('select-hid-device', (e, _d, cb) => (e.preventDefault(), cb()));
  ses.on('select-usb-device', (e, _d, cb) => (e.preventDefault(), cb()));
  ses.on('select-serial-port', (e, _p, _wc, cb) => (e.preventDefault(), cb('')));
  ses.setSpellCheckerEnabled(false);
  // Look like plain Chrome: some sites refuse "Electron" in the user agent.
  ses.setUserAgent(ses.getUserAgent().replace(/\s+Electron\/\S+/, '').replace(/\s+TheMoon\/\S+/i, '').replace(/\s+themoon-desktop\/\S+/i, ''));
  ses.registerPreloadScript({ type: 'frame', id: 'watch-frame', filePath: path.join(__dirname, 'watch-frame.js') });
  sealed = ses;
  void startAdBlocker(ses);
  return ses;
}

// Ghostery's open-source ad blocker (the same lists as uBlock-style blockers), in the watch page only.
// Its lists are cached on this PC and refreshed when the app starts. If it fails, pages still play.
async function startAdBlocker(ses) {
  try {
    const { ElectronBlocker } = require('@ghostery/adblocker-electron');
    const file = path.join(app.getPath('userData'), 'watch-adblock.bin');
    const blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, { path: file, read: fs.readFile, write: fs.writeFile });
    blocker.enableBlockingInSession(ses);
  } catch (err) {
    console.warn('watch together: ad blocker off:', err && err.message);
  }
}

/**
 * getWindow: the main window. isServerUrl: whether a URL is the user's TheMoon server.
 * Messages are only taken from the main window's TheMoon page.
 */
function setupWatch(ipcMain, getWindow, isServerUrl) {
  let view = null;
  let page = null; // { site, url, frames: Map, chosen, nudging, lastWake }
  let bounds = null;
  let tick = null;
  let fullScreen = false; // the player's own full screen button
  let bigScreen = false; // TheMoon's full screen button
  let offResize = null;
  let lastInput = 0; // when the person last clicked or typed on the page

  const fromApp = (e) => {
    const win = getWindow();
    return !!win && !win.isDestroyed() && e.sender === win.webContents && isServerUrl(e.senderFrame?.url || '');
  };
  const tell = (msg) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('watch:event', msg);
  };

  function close() {
    clearInterval(tick);
    tick = null;
    bounds = null;
    fullScreen = false;
    setBig(false);
    const win = getWindow();
    if (view) {
      try {
        if (win && !win.isDestroyed()) win.contentView.removeChildView(view);
      } catch {
        /* already gone */
      }
      try {
        view.webContents.close();
      } catch {
        /* already gone */
      }
    }
    if (offResize) offResize();
    offResize = null;
    view = null;
    page = null;
  }

  function layout() {
    const win = getWindow();
    if (!view || !win || win.isDestroyed()) return;
    if (fullScreen || bigScreen) {
      const [width, height] = win.getContentSize();
      view.setBounds({ x: 0, y: 0, width, height });
      return view.setVisible(true);
    }
    if (!bounds) return view.setVisible(false);
    const z = win.webContents.getZoomFactor() || 1;
    view.setBounds({ x: Math.round(bounds.x * z), y: Math.round(bounds.y * z), width: Math.max(0, Math.round(bounds.width * z)), height: Math.max(0, Math.round(bounds.height * z)) });
    view.setVisible(true);
  }

  // ------------------------------------------------------------ the video on the page

  function autoChoose() {
    let best = null;
    for (const [key, f] of page.frames) {
      if (f.frame.isDestroyed() || Date.now() - f.at > 3000) {
        page.frames.delete(key);
        continue;
      }
      for (const v of f.videos) {
        if (v.visible && v.w * v.h < 200 * 120) continue;
        // A hidden video can be a "sleeping" player that only shows its video after its play button is pressed.
        let score = v.visible ? v.w * v.h : 100;
        if (v.duration && v.duration >= 120) score *= 4; // ads and previews are short
        if (v.duration && v.duration >= 600) score *= 2;
        if (!v.paused) score *= 1.5;
        if (v.muted) score *= 0.5;
        if (!best || score > best.score) best = { key, i: v.i, score };
      }
    }
    page.chosen = best ? { key: best.key, i: best.i } : null;
  }
  function chosen() {
    if (!page || !page.chosen) return null;
    const f = page.frames.get(page.chosen.key);
    const v = f && f.videos.find((x) => x.i === page.chosen.i);
    return v ? { f, v } : null;
  }
  // Where the video is right now (the last report is up to 1 s old).
  const nowT = (c) => c.v.t + (c.v.paused ? 0 : ((Date.now() - c.f.at) / 1000) * c.v.rate);
  function cmd(c) {
    const ch = chosen();
    if (!ch || ch.f.frame.isDestroyed()) return false;
    ch.f.frame.send('watch:cmd', { ...c, i: ch.v.i });
    return true;
  }
  function wake() {
    if (!page) return;
    for (const f of page.frames.values()) if (!f.frame.isDestroyed()) f.frame.send('watch:wake');
  }

  // Bring this copy to where the leader is. s: { t, paused, rate, at } with at in this PC's clock.
  function follow(s) {
    const c = chosen();
    if (!c || c.f.ad) return; // our own ad: catch up once it's over
    if (!c.v.visible && Date.now() - page.lastWake > 4000) {
      page.lastWake = Date.now();
      wake();
      return;
    }
    const target = s.paused ? s.t : s.t + ((Date.now() - s.at) / 1000) * s.rate;
    const drift = nowT(c) - target;
    if (s.paused) {
      if (!c.v.paused) cmd({ action: 'pause' });
      if (Math.abs(drift) > 0.25) cmd({ action: 'seek', t: target });
      if (page.nudging) (cmd({ action: 'rate', rate: s.rate }), (page.nudging = false));
    } else if (c.v.paused) {
      cmd({ action: 'seek', t: target + 0.3 });
      cmd({ action: 'play' });
    } else if (Math.abs(drift) > 2) {
      cmd({ action: 'seek', t: target + 0.3 });
      page.nudging = false;
    } else if (Math.abs(drift) > 0.3) {
      // a small catch-up: slightly faster or slower instead of a jump
      cmd({ action: 'rate', rate: s.rate * (drift > 0 ? 0.95 : 1.05) });
      page.nudging = true;
    } else if (page.nudging && Math.abs(drift) < 0.1) {
      cmd({ action: 'rate', rate: s.rate });
      page.nudging = false;
    }
    if (!s.paused) page.drift = drift;
  }

  // ------------------------------------------------------------ opening the page

  function open(url) {
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    if (!view) {
      view = new WebContentsView({
        webPreferences: {
          session: sealedSession(),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          // with the sandbox on, this only lets our small script run in frames from other sites too
          nodeIntegrationInSubFrames: true,
          webSecurity: true,
          allowRunningInsecureContent: false,
          webviewTag: false,
          disableDialogs: true,
          navigateOnDragDrop: false,
          autoplayPolicy: 'no-user-gesture-required',
          spellcheck: false,
          backgroundThrottling: false,
        },
      });
      view.setBackgroundColor('#000000');
      view.setVisible(false);
      win.contentView.addChildView(view);
      const onResize = () => (fullScreen || bigScreen) && layout();
      win.on('resize', onResize);
      // left full screen some other way (F11, the window manager): put the page back in the call
      const onLeave = () => bigScreen && !fullScreen && ((bigScreen = false), layout(), tell({ kind: 'big', on: false }));
      win.on('leave-full-screen', onLeave);
      offResize = () => {
        if (win.isDestroyed()) return;
        win.removeListener('resize', onResize);
        win.removeListener('leave-full-screen', onLeave);
      };
      const wc = view.webContents;
      page = { site: '', url: '', frames: new Map(), chosen: null, nudging: false, lastWake: 0, drift: null };

      // pop-up ads are blocked; a sign-in pop-up opens in the page itself instead
      wc.setWindowOpenHandler(({ url: u }) => {
        if (isWeb(u) && isSignIn(u)) void wc.loadURL(u).catch(() => {});
        return { action: 'deny' };
      });
      const guard = (e, url2, isMain = true) => {
        if (!isMain || !page) return;
        // other sites are blocked (pop-under ads love redirects), except while the first page loads
        // (short links like youtu.be hop to the real site, and that becomes the site) and Google's
        // sign-in pages, so you can sign in with your own account
        if (!isWeb(url2) || (page.site && !sameSite(url2, page.site) && !isSignIn(url2))) e.preventDefault();
      };
      wc.on('will-navigate', (e, legacyUrl) => guard(e, e.url || legacyUrl));
      wc.on('will-redirect', (e, legacyUrl, _i, legacyMain) => guard(e, e.url || legacyUrl, e.isMainFrame ?? legacyMain));
      wc.on('will-prevent-unload', (e) => e.preventDefault());
      wc.on('login', (e, _d, _a, cb) => (e.preventDefault(), cb()));
      wc.on('select-bluetooth-device', (e, _l, cb) => (e.preventDefault(), cb('')));
      wc.on('render-process-gone', () => tell({ kind: 'crashed' }));
      // The player's own full screen fills the whole window; Esc gives it back.
      wc.on('enter-html-full-screen', () => {
        fullScreen = true;
        layout();
      });
      wc.on('leave-html-full-screen', () => {
        fullScreen = false;
        layout();
      });
      // Esc leaves TheMoon's full screen (the page has the keyboard while it fills the screen).
      wc.on('before-input-event', (e, input) => {
        if (bigScreen && !fullScreen && input.type === 'keyDown' && input.key === 'Escape') {
          e.preventDefault();
          setBig(false);
        }
      });
      // Only real clicks and key presses count as the person's own play / pause / jump. The player
      // also pauses and seeks by itself (ads, buffering, our own catch-up jumps landing late).
      wc.on('input-event', (_e, ev) => {
        if (/^(mouseDown|rawKeyDown|keyDown|gestureTap|touchStart)$/.test(ev.type)) lastInput = Date.now();
      });
      const onNav = (u, inPage) => {
        if (!page) return;
        if (!page.site && !isSignIn(u)) page.site = hostOf(u); // the first page that loaded (after any redirects)
        page.url = u;
        page.frames.clear();
        page.chosen = null;
        // on a sign-in page: nothing to keep in step (and nobody else should be sent there)
        tell({ kind: 'nav', url: u, title: wc.getTitle(), inPage: !!inPage, byUser: Date.now() - lastInput < 3000, signIn: isSignIn(u) && !sameSite(u, page.site) });
      };
      wc.on('did-navigate', (_e, u) => onNav(u, false));
      wc.on('did-navigate-in-page', (_e, u, isMain) => isMain && onNav(u, true));
      wc.on('page-title-updated', (_e, title) => page && tell({ kind: 'nav', url: page.url, title }));

      // Our frame script only. webContents.ipc is this page's alone, but a hacked page could still
      // send anything here, so it's all checked as plain data.
      const keyOf = (f) => `${f.processId}:${f.routingId}`;
      wc.ipc.on('watch:report', (e, m) => {
        if (!page || !e.senderFrame || !m || !Array.isArray(m.videos)) return;
        const videos = m.videos.slice(0, 20).map((v) => ({
          i: num(v && v.i, 0, 1000) ?? 0,
          w: num(v && v.w, 0, 20000) ?? 0,
          h: num(v && v.h, 0, 20000) ?? 0,
          visible: !!(v && v.visible),
          duration: num(v && v.duration, 0, 1e6),
          t: num(v && v.t, 0, 1e6) ?? 0,
          paused: !!(v && v.paused),
          muted: !!(v && v.muted),
          rate: num(v && v.rate, 0.0625, 16) ?? 1,
        }));
        page.frames.set(keyOf(e.senderFrame), { frame: e.senderFrame, videos, at: Date.now(), ad: m.ad === true });
      });
      wc.ipc.on('watch:media', (e, m) => {
        if (!page || !e.senderFrame || !m || m.echo || Date.now() - lastInput > 1500) return;
        const c = chosen();
        if (c && c.f.ad) return; // someone clicking around an ad
        if (!c || page.chosen.key !== keyOf(e.senderFrame) || page.chosen.i !== m.i) return; // not the main video
        const action = m.type === 'seeked' ? 'seek' : m.type;
        if (action !== 'play' && action !== 'pause' && action !== 'seek') return;
        tell({ kind: 'user', action, t: num(m.t, 0, 1e6) ?? 0 });
      });

      tick = setInterval(() => {
        if (!page) return;
        // during an ad the player's video is the ad: keep the episode's place, and count it as paused
        const cur = chosen();
        if (cur && cur.f.ad) {
          return tell({ kind: 'video', video: { t: page.beforeAd ?? 0, paused: true, rate: 1, duration: null, asleep: false, ad: true }, drift: null });
        }
        autoChoose();
        const c = chosen();
        if (c) page.beforeAd = nowT(c);
        tell({
          kind: 'video',
          video: c ? { t: nowT(c), paused: c.v.paused, rate: c.v.rate, duration: c.v.duration, asleep: !c.v.visible, ad: false } : null,
          drift: page.drift,
        });
      }, 1000);
    }
    page.site = ''; // set from where the page lands
    page.frames.clear();
    page.chosen = null;
    void view.webContents.loadURL(url).catch(() => tell({ kind: 'failed' }));
    layout();
  }

  // ------------------------------------------------------------ messages from TheMoon's page

  ipcMain.on('watch:open', (e, url) => {
    if (!fromApp(e) || !isWeb(url) || String(url).length > 2000) return;
    open(String(url));
  });
  ipcMain.on('watch:close', (e) => {
    if (fromApp(e)) close();
  });
  // Where the page goes in the window (CSS pixels of TheMoon's page), or null to hide it.
  ipcMain.on('watch:bounds', (e, b) => {
    if (!fromApp(e)) return;
    bounds = b && [b.x, b.y, b.width, b.height].every((n) => typeof n === 'number' && Number.isFinite(n)) ? { x: b.x, y: b.y, width: b.width, height: b.height } : null;
    layout();
  });
  // Follow the leader to another page of the same site.
  ipcMain.on('watch:navigate', (e, url) => {
    if (!fromApp(e) || !view || !page || !isWeb(url) || String(url).length > 2000) return;
    if (page.site && !sameSite(url, page.site)) return tell({ kind: 'refused', url: String(url) });
    if (page.url !== url) void view.webContents.loadURL(String(url)).catch(() => {});
  });
  ipcMain.on('watch:cmd', (e, c) => {
    if (!fromApp(e) || !page || !c) return;
    if (c.action === 'wake') return wake();
    const t = num(c.t, 0, 1e6);
    if (c.action === 'play' || c.action === 'pause') cmd({ action: c.action });
    if ((c.action === 'seek' || c.action === 'pause') && t != null) cmd({ action: 'seek', t });
  });
  ipcMain.on('watch:follow', (e, s) => {
    if (!fromApp(e) || !page || !s) return;
    const t = num(s.t, 0, 1e6);
    const rate = num(s.rate, 0.25, 4);
    const at = num(s.at, 0, 1e15);
    if (t == null || rate == null || at == null) return;
    follow({ t, rate, at, paused: s.paused === true });
  });
  // The whole screen for the page (TheMoon's own button, for players without one), or back.
  function setBig(on) {
    if (bigScreen === !!on) return;
    bigScreen = !!on;
    const win = getWindow();
    if (win && !win.isDestroyed()) win.setFullScreen(bigScreen);
    layout();
    if (bigScreen && view) view.webContents.focus();
    tell({ kind: 'big', on: bigScreen });
  }
  ipcMain.on('watch:big', (e, on) => {
    if (fromApp(e) && view) setBig(on === true);
  });
  // Sign out of every site in the watch page (its own store only).
  ipcMain.on('watch:forget', (e) => {
    if (!fromApp(e)) return;
    const ses = sealedSession();
    void ses.clearStorageData().then(() => ses.clearCache()).then(() => tell({ kind: 'forgot' }), () => {});
  });
  ipcMain.on('watch:reload', (e) => {
    if (fromApp(e) && view) view.webContents.reload();
  });

  return {
    close,
    // TheMoon's page reloaded or went away: nobody is driving the page any more.
    reset: close,
  };
}

module.exports = { setupWatch };
