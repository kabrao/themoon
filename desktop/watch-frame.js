// Watch together: runs in EVERY frame of the watched page (top page and each iframe, also ones from other sites),
// in Electron's isolated world: it shares the page's DOM but not its JavaScript, so the site
// can't see or change our variables, and we expose nothing to the site (no contextBridge).
//
// It only does three things:
//   1. every second, report the <video> elements it can see in this frame (pure data)
//   2. report play / pause / seeked / ratechange right away
//   3. obey 4 commands from the app: play, pause, seek, rate
'use strict';
const { ipcRenderer } = require('electron');

const isTop = window === window.top;
let ignoreUntil = 0; // echo guard: events right after a remote command are ours, not the user's
let lastVideos = [];
let lastSeek = { t: -1, at: 0 }; // our last jump: its "seeked" can arrive late on slow video

// Find videos, including inside open shadow roots (closed ones can't be reached).
function findVideos(root = document, out = []) {
  root.querySelectorAll('video').forEach((v) => out.push(v));
  root.querySelectorAll('*').forEach((el) => {
    if (el.shadowRoot) findVideos(el.shadowRoot, out);
  });
  return out;
}

function describe(v, i) {
  const r = v.getBoundingClientRect();
  const src = v.currentSrc || v.src || '';
  return {
    i,
    w: Math.round(r.width),
    h: Math.round(r.height),
    visible: r.width > 0 && r.height > 0 && getComputedStyle(v).visibility !== 'hidden',
    duration: Number.isFinite(v.duration) ? Math.round(v.duration) : null,
    t: Math.round(v.currentTime * 10) / 10,
    paused: v.paused,
    muted: v.muted,
    rate: v.playbackRate,
    readyState: v.readyState,
    // blob: means the player feeds the video itself (HLS/DASH through MSE, the usual case)
    srcKind: src.startsWith('blob:') ? 'blob(MSE)' : src ? src.split('?')[0].slice(0, 80) : 'none',
  };
}

// Is an ad playing in this frame's player? (YouTube marks its player; other players vary.)
function inAd() {
  return !!document.querySelector('.html5-video-player.ad-showing, .html5-video-player.ad-interrupting');
}
// Press "Skip ad" as soon as the player offers it. Only skip-ad buttons: never "Skip intro" and the
// like, which would move the episode.
function skipAd() {
  const sel = '.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-slot button, button[id^="skip-button"]';
  for (const b of document.querySelectorAll(sel)) {
    const r = b.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden') return b.click();
  }
  for (const b of document.querySelectorAll('button, [role="button"]')) {
    if (/^\s*skip\s+ads?\s*$/i.test(b.textContent || '') && b.getBoundingClientRect().width > 0) return b.click();
  }
}

function report() {
  lastVideos = findVideos();
  const ad = inAd();
  if (ad) skipAd();
  ipcRenderer.send('watch:report', {
    ad,
    isTop,
    url: location.href.slice(0, 200),
    title: isTop ? document.title.slice(0, 120) : '',
    videos: lastVideos.map(describe),
  });
}

// Media events don't bubble, but capture-phase listeners on document still see them
// (except inside shadow roots, which the 1 s scan covers).
for (const type of ['play', 'pause', 'seeked', 'ratechange', 'waiting', 'playing']) {
  document.addEventListener(
    type,
    (ev) => {
      const v = ev.target;
      if (!(v instanceof HTMLVideoElement)) return;
      lastVideos = findVideos();
      const i = lastVideos.indexOf(v);
      ipcRenderer.send('watch:media', {
        type,
        i,
        t: v.currentTime,
        rate: v.playbackRate,
        echo: Date.now() < ignoreUntil || (type === 'seeked' && Date.now() - lastSeek.at < 15000 && Math.abs(v.currentTime - lastSeek.t) < 1.5),
      });
    },
    true,
  );
}

// "Wake" a player that hides its video behind a big play button until clicked once.
// Press the player's own play button (so its controls stay right); if there isn't one, call play().
function findPlayButton(root = document) {
  const sel = '[aria-label*="play" i], [title*="play" i], [class*="play" i], [data-media-play-button], media-play-button';
  let best = null;
  const visit = (r) => {
    r.querySelectorAll(sel).forEach((el) => {
      if (/pause|playlist|player-|autoplay|display/i.test((el.getAttribute('aria-label') || '') + ' ' + (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className))) return;
      const b = el.getBoundingClientRect();
      if (b.width < 20 || b.height < 20 || getComputedStyle(el).visibility === 'hidden') return;
      if (!best || b.width * b.height > best.a) best = { el, a: b.width * b.height };
    });
    r.querySelectorAll('*').forEach((el) => el.shadowRoot && visit(el.shadowRoot));
  };
  visit(root);
  return best && best.el;
}
async function wake() {
  const vids = findVideos();
  const v = vids.find((x) => x.getBoundingClientRect().width > 0) || vids[0];
  if (v && v.getBoundingClientRect().width > 0 && v.readyState > 0) return 'already awake';
  const btn = findPlayButton();
  if (btn) {
    btn.click();
    return 'pressed';
  }
  if (v) {
    try {
      await v.play();
      return 'played';
    } catch {
      return 'refused';
    }
  }
  return 'nothing to wake in this frame';
}

ipcRenderer.on('watch:wake', async () => {
  if (!findVideos().length) return;
  ignoreUntil = Date.now() + 1500;
  await wake();
});

ipcRenderer.on('watch:cmd', async (_e, cmd) => {
  // Treat the command as data. Only these four actions exist.
  if (!cmd || typeof cmd !== 'object') return;
  const v = findVideos()[Number(cmd.i)];
  if (!v) return;
  ignoreUntil = Date.now() + 600;
  try {
    if (cmd.action === 'play') await v.play();
    else if (cmd.action === 'pause') v.pause();
    else if (cmd.action === 'seek' && Number.isFinite(cmd.t)) {
      lastSeek = { t: Math.max(0, cmd.t), at: Date.now() };
      v.currentTime = lastSeek.t;
    } else if (cmd.action === 'rate' && cmd.rate >= 0.25 && cmd.rate <= 4) v.playbackRate = cmd.rate;
  } catch {
    /* the player refused (autoplay rules, still loading): the next sync tick tries again */
  }
});

setInterval(report, 1000);
// the skip button can show up between two reports: look a bit more often while an ad plays
setInterval(() => inAd() && skipAd(), 300);
