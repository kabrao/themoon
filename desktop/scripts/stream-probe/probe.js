// TheMoon stream probe: shares this screen to the real voice server the same way the app does,
// watches it back from a second connection, and records what the sender really sends (each copy)
// and what a viewer really gets. Bundled into probe.bundle.js (see README in main.js).
import { Room, Track, VideoPreset, VideoQuality, LocalVideoTrack } from 'livekit-client';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const status = (m) => {
  document.getElementById('s').textContent = m;
  window.probe?.progress(m);
};

// Busy, game-like picture so the screen keeps changing.
const c = document.getElementById('c');
const g = c.getContext('2d');
const t0 = performance.now();
function draw(now) {
  c.width = innerWidth * devicePixelRatio;
  c.height = innerHeight * devicePixelRatio;
  const t = (now - t0) / 1000;
  for (let i = 0; i < 24; i++) {
    g.fillStyle = `hsl(${(i * 15 + t * 90) % 360} 70% 45%)`;
    g.fillRect((i * 97 + t * 400) % c.width, (i * 53) % c.height, 220, 160);
  }
  g.fillStyle = '#fff';
  g.font = `${18 * devicePixelRatio}px monospace`;
  for (let y = 0; y < 30; y++) g.fillText(`line ${y} ${(t * 1000 + y * 37).toFixed(0)} the quick brown fox jumps over the lazy dog 0123456789`, 30, (y + 1) * 34 * devicePixelRatio + ((t * 120) % 34));
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

// Same as client/src/voice/voice.ts (1.12.1).
const BITRATE = { '1080p': { 30: 5_000_000, 60: 8_000_000 } };
function gpuLayers(shortSide, fps) {
  return shortSide >= 900 ? [new VideoPreset(1280, 720, fps >= 60 ? 2_000_000 : 1_500_000, Math.min(fps, 30))] : [];
}
function screenLayers(shortSide, fps) {
  const layers = [new VideoPreset(640, 360, 400_000, Math.min(fps, 15))];
  if (shortSide >= 900) layers.push(new VideoPreset(1280, 720, fps >= 60 ? 2_000_000 : 1_500_000, Math.min(fps, 30)));
  return layers;
}

const TESTS = [
  { name: 'app gpu 1080p60 (as shipped)', gpu: true, fps: 60 },
  { name: 'app gpu 1080p30 (as shipped)', gpu: true, fps: 30 },
  { name: 'app gpu 1080p60, viewer picks by window size', gpu: true, fps: 60, adaptive: true },
  { name: 'gpu 1080p60, no extra copy', gpu: true, fps: 60, noSimulcast: true },
  { name: 'gpu 1080p60, maintain-framerate', gpu: true, fps: 60, degradation: 'maintain-framerate' },
  { name: 'vp8 1080p60 (old encoder)', gpu: false, fps: 60 },
];

async function sampleSender(track, prev) {
  const rep = await track.sender.getStats();
  const layers = [];
  let link = {};
  let codec = {};
  rep.forEach((s) => {
    if (s.type === 'outbound-rtp' && s.kind === 'video') {
      const p = prev[s.id];
      const kbps = p ? Math.round(((s.bytesSent - p.bytes) * 8) / (s.timestamp - p.ts)) : null;
      prev[s.id] = { bytes: s.bytesSent, ts: s.timestamp };
      layers.push({ rid: s.rid, w: s.frameWidth, h: s.frameHeight, fps: s.framesPerSecond, kbps, enc: s.encoderImplementation, gpu: s.powerEfficientEncoder, limit: s.qualityLimitationReason, limitTimes: s.qualityLimitationDurations, targetKbps: s.targetBitrate ? Math.round(s.targetBitrate / 1000) : undefined, active: s.active, codecId: s.codecId, encodeMsPerFrame: s.framesEncoded ? +((s.totalEncodeTime / s.framesEncoded) * 1000).toFixed(1) : null });
    }
    if (s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') link = { availableOutKbps: s.availableOutgoingBitrate ? Math.round(s.availableOutgoingBitrate / 1000) : null, rttMs: s.currentRoundTripTime ? Math.round(s.currentRoundTripTime * 1000) : null };
  });
  rep.forEach((s) => {
    if (s.type === 'codec' && layers.some((l) => l.codecId === s.id)) codec = { mime: s.mimeType, fmtp: s.sdpFmtpLine };
  });
  layers.forEach((l) => delete l.codecId);
  layers.sort((a, b) => (b.w || 0) - (a.w || 0));
  return { layers, link, codec };
}

async function sampleViewer(remoteTrack, prev) {
  if (!remoteTrack?.receiver) return null;
  const rep = await remoteTrack.receiver.getStats();
  let out = null;
  rep.forEach((s) => {
    if (s.type === 'inbound-rtp' && s.kind === 'video') {
      const kbps = prev.bytes != null ? Math.round(((s.bytesReceived - prev.bytes) * 8) / (s.timestamp - prev.ts)) : null;
      prev.bytes = s.bytesReceived;
      prev.ts = s.timestamp;
      out = { w: s.frameWidth, h: s.frameHeight, fps: s.framesPerSecond, kbps, dec: s.decoderImplementation, dropped: s.framesDropped, freezes: s.freezeCount, codecId: s.codecId };
    }
  });
  if (out) {
    rep.forEach((s) => {
      if (s.type === 'codec' && s.id === out.codecId) out.mime = s.mimeType;
    });
    delete out.codecId;
  }
  return out;
}

async function runTest(cfg, url, tokens, secs) {
  const res = { ...cfg, samples: [] };
  const pub = new Room({ dynacast: true });
  const sub = new Room({ adaptiveStream: cfg.adaptive ? { pixelDensity: 'screen' } : false, dynacast: true });
  let remote = null;
  let video = null;
  sub.on('trackSubscribed', (t, publication) => {
    if (t.source !== Track.Source.ScreenShare) return;
    remote = t;
    if (!cfg.adaptive) publication.setVideoQuality(VideoQuality.HIGH);
    video = document.createElement('video');
    video.muted = true;
    video.style.cssText = 'position:fixed;right:0;top:0;width:60vw;height:60vh;opacity:0.02;pointer-events:none';
    document.body.appendChild(video);
    t.attach(video);
  });
  try {
    await pub.connect(url, tokens.pub);
    await sub.connect(url, tokens.sub);
    const q = { width: 1920, height: 1080, fps: cfg.fps, bitrate: BITRATE['1080p'][cfg.fps] };
    const tracks = await pub.localParticipant.createScreenTracks({ audio: false, resolution: { width: q.width, height: q.height, frameRate: q.fps }, contentHint: q.fps >= 60 ? 'motion' : 'detail' });
    const t = tracks.find((x) => x.kind === 'video');
    const set = t.mediaStreamTrack.getSettings();
    res.captured = { w: set.width, h: set.height, fps: set.frameRate };
    const short = Math.min(set.width || 1080, set.height || 1920);
    await pub.localParticipant.publishTrack(t, {
      source: Track.Source.ScreenShare,
      screenShareEncoding: { maxBitrate: q.bitrate, maxFramerate: q.fps, priority: 'high' },
      screenShareSimulcastLayers: cfg.gpu ? gpuLayers(short, q.fps) : screenLayers(short, q.fps),
      simulcast: cfg.noSimulcast ? false : cfg.gpu ? short >= 900 : true,
      degradationPreference: cfg.degradation || (q.fps >= 60 ? 'balanced' : 'maintain-resolution'),
      videoCodec: cfg.gpu ? 'h264' : 'vp8',
      ...(cfg.gpu ? { backupCodec: { codec: 'vp8' } } : {}),
    });
    res.senderParams = t.sender.getParameters().encodings.map((e) => ({ rid: e.rid, active: e.active, maxBitrate: e.maxBitrate, maxFramerate: e.maxFramerate, scaleDown: e.scaleResolutionDownBy }));
    const prevS = {};
    const prevV = {};
    for (let i = 0; i < secs / 2; i++) {
      await sleep(2000);
      const s = await sampleSender(t, prevS);
      const v = await sampleViewer(remote, prevV);
      const pubInfo = [...sub.remoteParticipants.values()][0]?.getTrackPublication(Track.Source.ScreenShare);
      res.samples.push({ sec: (i + 1) * 2, sender: s, viewer: v, viewerLayer: pubInfo?.videoQuality, senderActive: t.sender.getParameters().encodings.map((e) => e.active) });
      const top = s.layers[0] || {};
      status(`${cfg.name}: sending ${top.w}x${top.h} ${top.fps ?? '-'} fps (${top.enc}, ${top.limit}) | viewer gets ${v ? `${v.w}x${v.h} ${v.fps ?? '-'} fps` : '…'} | ${(i + 1) * 2}/${secs}s`);
    }
    await pub.localParticipant.unpublishTrack(t);
    t.stop();
  } catch (e) {
    res.error = String(e?.stack || e);
  } finally {
    video?.remove();
    await pub.disconnect().catch(() => {});
    await sub.disconnect().catch(() => {});
  }
  return res;
}

(async () => {
  try {
    const cfg = await window.probe.config();
    const out = [];
    for (const test of TESTS) {
      status(`Starting: ${test.name}`);
      out.push(await runTest(test, cfg.url, cfg.tokens, cfg.secs || 40));
      await sleep(3000);
    }
    window.probe.done(out);
  } catch (e) {
    window.probe.done([{ error: String(e?.stack || e) }]);
  }
})();
