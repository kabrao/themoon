import {
  ConnectionQuality,
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  TrackEvent,
  VideoPreset,
  VideoPresets,
  createLocalAudioTrack,
  type LocalAudioTrack,
  type LocalTrack,
  type LocalTrackPublication,
  type Participant,
  type RemoteTrack,
  type RemoteTrackPublication,
  type RemoteParticipant,
} from 'livekit-client';
import { createWithEqualityFn } from 'zustand/traditional';
import { errorMessage, post } from '../lib/api';
import { getPrefs, setPrefs, usePrefs } from '../lib/prefs';
import { getSocket, setVoiceHooks } from '../lib/socket';
import type { StreamSeen } from '../lib/types';
import { ring, sounds, unlockAudio } from '../lib/sounds';
import { getState } from '../lib/store';
import { toast } from '../lib/ui';
import { MicProcessor, chainNeeded } from './micProcessor';

const CAMERA_ENCODING = { maxBitrate: 2_500_000, maxFramerate: 30 };

export type ScreenSize = '720p' | '1080p' | '1440p';
export type ScreenFps = 30 | 60 | 120;

export const SCREEN_SIZES: Record<ScreenSize, { label: string; width: number; height: number }> = {
  '720p': { label: '720p', width: 1280, height: 720 },
  '1080p': { label: '1080p', width: 1920, height: 1080 },
  '1440p': { label: '1440p', width: 2560, height: 1440 },
};
export const SCREEN_FPS: ScreenFps[] = [30, 60, 120];

// Bitrate for each size and frame rate. The old bitrates (1.8 to 6 Mbps) made fast scenes in games
// break into blocks. More frames need more bits, but not twice as many: frames close together look alike.
const SCREEN_BITRATES: Record<ScreenSize, Record<ScreenFps, number>> = {
  '720p': { 30: 2_500_000, 60: 4_000_000, 120: 6_000_000 },
  '1080p': { 30: 5_000_000, 60: 8_000_000, 120: 12_000_000 },
  '1440p': { 30: 8_000_000, 60: 12_000_000, 120: 16_000_000 },
};

export function screenBitrate(size: ScreenSize, fps: ScreenFps) {
  return SCREEN_BITRATES[size][fps];
}

/** Settings saved before size and frame rate were separate ("1080p60") still work. */
export function normalizeScreen(p: { screenSize?: unknown; screenFps?: unknown }): { size: ScreenSize; fps: ScreenFps } {
  const size = (Object.keys(SCREEN_SIZES) as ScreenSize[]).includes(p.screenSize as ScreenSize) ? (p.screenSize as ScreenSize) : '1080p';
  const fps = SCREEN_FPS.includes(p.screenFps as ScreenFps) ? (p.screenFps as ScreenFps) : 30;
  return { size, fps };
}

interface VoiceUI {
  status: 'idle' | 'connecting' | 'connected' | 'reconnecting';
  channelId: string | null;
  guildId: string | null;
  selfMute: boolean;
  selfDeaf: boolean;
  camera: boolean;
  screen: boolean;
  pttDown: boolean;
  /** how loud your mic is right now, 0..1 (only while it's sending) */
  micLevel: number;
  /** we've heard nothing from your mic for a while although it should be sending */
  micSilent: boolean;
  needsAudioUnlock: boolean;
  joinedAt: number | null;
  /** bumps whenever participants/tracks change so views re-render */
  version: number;
  speaking: Record<string, boolean>;
  quality: Record<string, ConnectionQuality>;
  /** while you share your screen: what each viewer really gets, measured on their side */
  seen: Record<string, StreamSeen & { at: number }>;
  /** your share can't film TheMoon itself (a window is shared, or the app keeps itself out), so the live preview is safe */
  shareLoopFree: boolean;
  error: string | null;
}

export const useVoice = createWithEqualityFn<VoiceUI>()(() => ({
  status: 'idle',
  channelId: null,
  guildId: null,
  selfMute: false,
  selfDeaf: false,
  camera: false,
  screen: false,
  pttDown: false,
  micLevel: 0,
  micSilent: false,
  needsAudioUnlock: false,
  joinedAt: null,
  version: 0,
  speaking: {},
  quality: {},
  seen: {},
  shareLoopFree: false,
  error: null,
}), Object.is);

const vset = useVoice.setState;
let room: Room | null = null;
let muteBeforeDeaf = false;
let joinSeq = 0;
const audioEls = new Map<string, HTMLMediaElement>();
let audioHost: HTMLDivElement | null = null;

export function getRoom(): Room | null {
  return room;
}

function bump() {
  vset((s) => ({ version: s.version + 1 }));
}

function host(): HTMLDivElement {
  if (!audioHost) {
    audioHost = document.createElement('div');
    audioHost.style.display = 'none';
    audioHost.id = 'voice-audio';
    document.body.appendChild(audioHost);
  }
  return audioHost;
}

function volumeFor(identity: string, stream: boolean): number {
  const p = getPrefs();
  const v = (stream ? p.streamVolumes : p.userVolumes)[identity];
  return typeof v === 'number' ? Math.max(0, Math.min(1, v)) : 1;
}

function applyAudio() {
  const deaf = useVoice.getState().selfDeaf;
  for (const [key, el] of audioEls) {
    const [identity, , source] = key.split('|');
    el.muted = deaf;
    el.volume = volumeFor(identity, source === Track.Source.ScreenShareAudio);
  }
}

function audioKey(pub: RemoteTrackPublication, p: RemoteParticipant) {
  // The source is in the key so a stream's sound can have its own volume, apart from their voice.
  return `${p.identity}|${pub.trackSid}|${pub.source}`;
}

function attachAudio(track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) {
  if (track.kind !== Track.Kind.Audio) return;
  const key = audioKey(pub, p);
  audioEls.get(key)?.remove();
  const el = track.attach();
  el.setAttribute('data-voice', key);
  host().appendChild(el);
  audioEls.set(key, el);
  applyAudio();
}

function detachAudio(track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) {
  const key = audioKey(pub, p);
  const el = audioEls.get(key);
  if (el) {
    track.detach(el);
    el.remove();
    audioEls.delete(key);
  }
}

function emitFlags() {
  const s = useVoice.getState();
  if (s.status === 'idle') return;
  getSocket()?.emit('voice:update', { selfMute: s.selfMute, selfDeaf: s.selfDeaf, selfVideo: s.camera, selfStream: s.screen });
}

export function micConstraints() {
  const p = getPrefs();
  return {
    deviceId: p.inputDeviceId && p.inputDeviceId !== 'default' ? p.inputDeviceId : undefined,
    echoCancellation: p.echoCancellation,
    // With strong noise suppression on, RNNoise does the job; doing both makes voices sound watery.
    noiseSuppression: p.strongNoise ? false : p.noiseSuppression,
    // LiveKit turns the system's "voice isolation" on by default. On top of RNNoise that's a third
    // clean-up pass, which is what makes voices sound underwater.
    voiceIsolation: p.strongNoise ? false : p.noiseSuppression,
    autoGainControl: p.autoGainControl,
    channelCount: 1,
    sampleRate: 48000,
  };
}

/** 64 kbps Opus (LiveKit's default is 48). Clear voice, still tiny next to video. */
const MIC_PUBLISH = { audioPreset: { maxBitrate: 64_000 }, dtx: false, red: true };

/**
 * The sound of a screen share (a game, a video, music): stereo and clean. The browser's voice
 * clean-up is off because it treats music as noise. `restrictOwnAudio` asks the browser to leave out
 * TheMoon's own sound, so friends don't hear their own voices come back through your stream. Chrome
 * honours it; the desktop app's Windows system sound ("loopback") may still include it.
 */
const SCREEN_AUDIO_CAPTURE = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 2,
  restrictOwnAudio: true,
  suppressLocalAudioPlayback: false,
};
/** 128 kbps stereo Opus, like a music stream (it used to go out as 64 kbps mono, the same as a mic). */
const SCREEN_AUDIO_PUBLISH = { audioPreset: { maxBitrate: 128_000 }, forceStereo: true, dtx: false, red: false };

// ---- mic clean-up (RNNoise + volume) and a level meter
let audioCtx: AudioContext | null = null;
export function sharedAudioContext(): AudioContext {
  if (!audioCtx || audioCtx.state === 'closed') audioCtx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {});
  return audioCtx;
}

function micChainOptions() {
  const p = getPrefs();
  return { strongNoise: p.strongNoise, gain: p.inputGain };
}

async function setupMicTrack(track: LocalAudioTrack) {
  const opts = micChainOptions();
  try {
    if (chainNeeded(opts)) {
      track.setAudioContext(sharedAudioContext());
      await track.setProcessor(new MicProcessor(opts));
    } else if (track.getProcessor()) {
      await track.stopProcessor();
    }
  } catch (err) {
    console.warn('mic clean-up failed, sending the plain mic', err);
    toast('Strong noise suppression couldn’t start, so your mic is sent as is.', 'error');
  }
  startMicMeter(track);
  // Switching mics swaps the underlying track: point the meter at the new one.
  if (!meteredTracks.has(track)) {
    meteredTracks.add(track);
    track.on(TrackEvent.Restarted, () => {
      // give the clean-up a moment to rebuild on the new mic first
      setTimeout(() => {
        if (room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.track === track) startMicMeter(track);
      }, 300);
    });
  }
}
const meteredTracks = new WeakSet<LocalAudioTrack>();

let meter: { stop: () => void } | null = null;
let silentWarned = false;
function startMicMeter(track: LocalAudioTrack) {
  meter?.stop();
  const ctx = sharedAudioContext();
  // Measure the raw mic (before clean-up): it tells us whether the device is giving us any sound at all.
  const proc = track.getProcessor();
  const raw = proc instanceof MicProcessor && proc.inputTrack ? proc.inputTrack : track.mediaStreamTrack;
  const src = ctx.createMediaStreamSource(new MediaStream([raw]));
  const an = ctx.createAnalyser();
  an.fftSize = 1024;
  src.connect(an);
  const buf = new Float32Array(an.fftSize);
  // Some mics (and gated virtual mics like Elgato Wave Link) go fully silent between words, so we only
  // warn when a mic hasn't given us a single sound since it started.
  let heardAny = false;
  let sendingMs = 0;
  const timer = setInterval(() => {
    const s = useVoice.getState();
    if (s.status !== 'connected') return;
    const sending = micShouldSend();
    an.getFloatTimeDomainData(buf);
    let sum = 0;
    let peak = 0;
    for (const v of buf) {
      sum += v * v;
      peak = Math.max(peak, Math.abs(v));
    }
    const rms = Math.sqrt(sum / buf.length);
    // Map -60..0 dB to 0..1
    const level = sending && rms > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(rms) + 60) / 60)) : 0;
    if (Math.abs(level - s.micLevel) > 0.04 || (level === 0) !== (s.micLevel === 0)) vset({ micLevel: level });
    if (peak > 1e-4) heardAny = true;
    if (sending) sendingMs += 100;
    const silent = !heardAny && sending && sendingMs > 8000;
    if (silent !== s.micSilent) vset({ micSilent: silent });
    if (silent && !silentWarned) {
      silentWarned = true;
      toast('We can’t hear anything from your mic. Open Settings → Voice & video and pick another input, or use “Find my mic” there.', 'error');
    }
  }, 100);
  meter = {
    stop: () => {
      clearInterval(timer);
      try {
        src.disconnect();
      } catch {
        /* gone */
      }
    },
  };
}
function stopMicMeter() {
  meter?.stop();
  meter = null;
  vset({ micLevel: 0, micSilent: false });
}

/** Is the mic actually sending right now? (voice activity mode: not muted; PTT: key held) */
function micShouldSend(): boolean {
  const s = useVoice.getState();
  if (s.selfMute || s.selfDeaf) return false;
  if (getPrefs().inputMode === 'ptt') return s.pttDown;
  return true;
}

/**
 * Make the mic match what it should be doing. Calls are queued so a fast press-and-release of the
 * push-to-talk key can't finish out of order and leave the mic stuck on (or off).
 */
let micBusy: Promise<void> | null = null;
let micAgain = false;
function syncMic(): Promise<void> {
  if (micBusy) {
    micAgain = true;
    return micBusy;
  }
  micBusy = (async () => {
    do {
      micAgain = false;
      await applyMic();
    } while (micAgain);
  })().finally(() => {
    micBusy = null;
  });
  return micBusy;
}

async function applyMic() {
  const r = room;
  if (!r || useVoice.getState().status === 'idle') return;
  const send = micShouldSend();
  try {
    const pub = r.localParticipant.getTrackPublication(Track.Source.Microphone);
    if (!send && !pub && getPrefs().inputMode === 'ptt' && !useVoice.getState().selfMute) {
      // Push to talk: get the mic ready now (published but muted), so pressing the key only has to
      // unmute it. Otherwise the first press waits for the mic to start and your first words get cut.
      const track = await createLocalAudioTrack(micConstraints());
      if (room !== r) {
        track.stop();
        return;
      }
      await track.mute();
      await r.localParticipant.publishTrack(track, { source: Track.Source.Microphone, ...MIC_PUBLISH });
      await setupMicTrack(track);
      return;
    }
    const had = !!pub;
    const res = await r.localParticipant.setMicrophoneEnabled(send, micConstraints(), MIC_PUBLISH);
    if (!had && res?.track && room === r) await setupMicTrack(res.track as LocalAudioTrack);
  } catch (err) {
    if (room !== r) return;
    vset({ selfMute: true });
    emitFlags();
    toast(micError(err), 'error');
  }
}

/** Where to go to allow the mic or camera: the browser's site settings, or the system's in the desktop app. */
function whereToAllow(device: 'Microphone' | 'Camera'): string {
  const desktop = (window as any).themoonDesktop as { platform?: string } | undefined;
  if (!desktop) return 'Allow it in your browser’s site settings.';
  if (desktop.platform === 'win32') return `Allow it in Windows Settings → Privacy & security → ${device}.`;
  return 'Allow it in your system settings.';
}

function micError(err: unknown): string {
  const name = (err as any)?.name;
  if (name === 'NotAllowedError') return `Microphone access is blocked. ${whereToAllow('Microphone')}`;
  if (name === 'NotFoundError') return 'No microphone found. You can still listen.';
  return `Microphone problem: ${errorMessage(err)}`;
}

function wireRoom(r: Room, channelId: string) {
  r.on(RoomEvent.TrackSubscribed, (track, pub, p) => {
    attachAudio(track, pub, p);
    bump();
  })
    .on(RoomEvent.TrackUnsubscribed, (track, pub, p) => {
      detachAudio(track, pub, p);
      bump();
    })
    .on(RoomEvent.ParticipantConnected, () => {
      sounds.join();
      bump();
    })
    .on(RoomEvent.ParticipantDisconnected, () => {
      sounds.leave();
      bump();
    })
    .on(RoomEvent.TrackPublished, bump)
    .on(RoomEvent.TrackUnpublished, bump)
    .on(RoomEvent.TrackMuted, bump)
    .on(RoomEvent.TrackUnmuted, bump)
    .on(RoomEvent.LocalTrackPublished, bump)
    .on(RoomEvent.LocalTrackUnpublished, (pub: LocalTrackPublication) => {
      if (pub.source === Track.Source.ScreenShare) {
        // The picture stopped (say from the "Stop sharing" bar): take the stream's sound down with it.
        const sound = r.localParticipant.getTrackPublication(Track.Source.ScreenShareAudio);
        if (sound?.track) void r.localParticipant.unpublishTrack(sound.track).catch(() => {});
      }
      if (pub.source === Track.Source.ScreenShare && useVoice.getState().screen) {
        vset({ screen: false, seen: {}, shareLoopFree: false });
        void captureShield?.(false);
        sounds.streamStop();
        emitFlags();
      }
      if (pub.source === Track.Source.Camera && useVoice.getState().camera) {
        vset({ camera: false });
        emitFlags();
      }
      bump();
    })
    .on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
      const speaking: Record<string, boolean> = {};
      for (const sp of speakers) speaking[sp.identity] = true;
      vset({ speaking });
    })
    .on(RoomEvent.ConnectionQualityChanged, (q: ConnectionQuality, p: Participant) => {
      vset((s) => ({ quality: { ...s.quality, [p.identity]: q } }));
    })
    .on(RoomEvent.Reconnecting, () => vset({ status: 'reconnecting' }))
    .on(RoomEvent.Reconnected, () => vset({ status: 'connected' }))
    .on(RoomEvent.AudioPlaybackStatusChanged, () => vset({ needsAudioUnlock: !r.canPlaybackAudio }))
    .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
      if (room !== r || useVoice.getState().channelId !== channelId) return;
      let msg: string | null = null;
      if (reason === DisconnectReason.DUPLICATE_IDENTITY) msg = 'You joined voice from somewhere else.';
      else if (reason === DisconnectReason.PARTICIPANT_REMOVED) msg = 'You were disconnected from voice.';
      else if (reason === DisconnectReason.ROOM_DELETED) msg = 'The room was closed.';
      else if (reason !== DisconnectReason.CLIENT_INITIATED) msg = 'Lost the voice connection.';
      cleanup(true);
      if (msg) toast(msg);
    });
}

function cleanup(emitLeave: boolean) {
  const wasConnected = useVoice.getState().status !== 'idle';
  if (emitLeave && wasConnected) getSocket()?.emit('voice:leave');
  for (const el of audioEls.values()) el.remove();
  audioEls.clear();
  stopMicMeter();
  silentWarned = false;
  if (useVoice.getState().screen) void captureShield?.(false);
  const r = room;
  room = null;
  if (r) {
    r.removeAllListeners();
    void r.disconnect().catch(() => {});
  }
  vset({
    status: 'idle',
    channelId: null,
    guildId: null,
    camera: false,
    screen: false,
    pttDown: false,
    joinedAt: null,
    speaking: {},
    quality: {},
    seen: {},
    shareLoopFree: false,
    needsAudioUnlock: false,
    version: useVoice.getState().version + 1,
  });
}

export async function joinVoice(channelId: string): Promise<boolean> {
  const s = useVoice.getState();
  if (s.channelId === channelId && s.status !== 'idle') return true;
  unlockAudio();
  const seq = ++joinSeq;
  if (s.status !== 'idle') cleanup(true);
  const ch = getState().channels[channelId];
  vset({ status: 'connecting', channelId, guildId: ch?.guildId ?? null, error: null, camera: false, screen: false });
  try {
    const { url, token } = await post<{ url: string; token: string }>('/voice/token', { channelId });
    if (seq !== joinSeq) return false;
    const p = getPrefs();
    const r = new Room({
      // Pick the video quality that fits the tile on screen. 'screen' counts real pixels (Windows
      // display scaling, HiDPI laptops), so a big tile gets the sharp layer instead of a blurry one.
      adaptiveStream: { pixelDensity: 'screen' },
      dynacast: true,
      disconnectOnPageLeave: true,
      stopLocalTrackOnUnpublish: true,
      audioCaptureDefaults: micConstraints(),
      videoCaptureDefaults: {
        resolution: VideoPresets.h720.resolution,
        deviceId: p.videoDeviceId || undefined,
      },
      audioOutput: p.outputDeviceId && p.outputDeviceId !== 'default' ? { deviceId: p.outputDeviceId } : undefined,
      publishDefaults: {
        simulcast: true,
        dtx: false,
        red: true,
        audioPreset: MIC_PUBLISH.audioPreset,
        videoCodec: 'vp8',
        // Camera: 720p at up to 2.5 Mbps (the default is lower and smears on movement), plus
        // 180p/360p copies for small tiles and slow connections.
        videoEncoding: CAMERA_ENCODING,
        videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
      },
    });
    room = r;
    wireRoom(r, channelId);
    await r.connect(url, token, { autoSubscribe: true });
    if (seq !== joinSeq || room !== r) {
      void r.disconnect();
      return false;
    }
    vset({ status: 'connected', joinedAt: Date.now(), needsAudioUnlock: !r.canPlaybackAudio });
    // pick up anyone already in the room
    for (const rp of r.remoteParticipants.values()) {
      for (const pub of rp.trackPublications.values()) {
        if (pub.track && pub.kind === Track.Kind.Audio) attachAudio(pub.track as RemoteTrack, pub, rp);
      }
    }
    await syncMic();
    // Left or switched rooms while the mic was starting: don't tell the server we joined.
    if (seq !== joinSeq || room !== r) return false;
    const flags = useVoice.getState();
    const ack = await getSocket()
      ?.timeout(8000)
      .emitWithAck('voice:join', { channelId, selfMute: flags.selfMute, selfDeaf: flags.selfDeaf, selfVideo: false, selfStream: false })
      .catch(() => ({ ok: false, error: 'The server didn’t answer.' }));
    if (seq !== joinSeq) {
      // Left while the server was answering. If nothing else is connecting, undo the join
      // (a new join to another room replaces it on the server by itself).
      if (ack?.ok && useVoice.getState().status === 'idle') getSocket()?.emit('voice:leave');
      return false;
    }
    if (ack && !ack.ok) {
      // Timed out or refused: make sure the server doesn't keep us listed in the room.
      getSocket()?.emit('voice:leave');
      cleanup(false);
      toast(ack.error ?? 'Couldn’t join voice.', 'error');
      return false;
    }
    sounds.join();
    bump();
    return true;
  } catch (err) {
    if (seq !== joinSeq) return false;
    cleanup(false);
    const msg = errorMessage(err);
    vset({ error: msg });
    toast(/could not establish|failed to fetch|websocket|signal/i.test(msg) ? 'Couldn’t reach the voice server. It may be down or blocked by your network.' : msg, 'error');
    return false;
  }
}

export function leaveVoice() {
  if (useVoice.getState().status === 'idle') return;
  joinSeq++;
  sounds.leave();
  cleanup(true);
}

export async function toggleMute() {
  const s = useVoice.getState();
  if (s.selfDeaf && s.selfMute) {
    // unmuting while deafened undeafens too
    vset({ selfDeaf: false, selfMute: false });
    sounds.undeafen();
    applyAudio();
  } else {
    vset({ selfMute: !s.selfMute });
    if (s.selfMute) sounds.unmute();
    else sounds.mute();
  }
  await syncMic();
  emitFlags();
}

export async function toggleDeafen() {
  const s = useVoice.getState();
  if (!s.selfDeaf) {
    muteBeforeDeaf = s.selfMute;
    vset({ selfDeaf: true, selfMute: true });
    sounds.deafen();
  } else {
    vset({ selfDeaf: false, selfMute: muteBeforeDeaf });
    sounds.undeafen();
  }
  applyAudio();
  await syncMic();
  emitFlags();
}

export async function toggleCamera() {
  if (!room) return;
  const on = !useVoice.getState().camera;
  try {
    await room.localParticipant.setCameraEnabled(
      on,
      {
        resolution: VideoPresets.h720.resolution,
        deviceId: getPrefs().videoDeviceId || undefined,
      },
      { videoEncoding: CAMERA_ENCODING, videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360] },
    );
    vset({ camera: on });
    emitFlags();
    bump();
  } catch (err) {
    const name = (err as any)?.name;
    toast(
      name === 'NotAllowedError'
        ? `Camera access is blocked. ${whereToAllow('Camera')}`
        : name === 'NotFoundError'
          ? 'No camera found.'
          : `Camera problem: ${errorMessage(err)}`,
      'error',
    );
  }
}

let screenStarting = false;
export async function startScreenShare() {
  const r = room;
  // One share at a time: the picker can be open while the menu is clicked again.
  if (!r || screenStarting || r.localParticipant.getTrackPublication(Track.Source.ScreenShare)) return;
  screenStarting = true;
  try {
    await shareScreen(r);
  } finally {
    screenStarting = false;
  }
}

/** Can this browser send H.264 at all? (The graphics card setting needs it.) */
export function canSendH264() {
  try {
    return !!RTCRtpSender.getCapabilities?.('video')?.codecs.some((c) => c.mimeType.toLowerCase() === 'video/h264');
  } catch {
    return false;
  }
}

async function shareScreen(r: Room) {
  const prefs = getPrefs();
  // Graphics card test: graphics cards can't encode VP8, but they can encode H.264. The browser
  // runs one encoder per copy of the stream and quietly moves a copy to the CPU when the card
  // refuses its size: in 1.11.2 that was most likely the tiny 360p copy (too small) and 1440p (too
  // big for this encoder). So here the stream stays at 1080p or less, and the only extra copy is 720p.
  const gpu = !!prefs.screenGpu && canSendH264();
  const picked = normalizeScreen(prefs);
  const size: ScreenSize = gpu && picked.size === '1440p' ? '1080p' : picked.size;
  const fps = picked.fps;
  const q = { ...SCREEN_SIZES[size], fps, bitrate: screenBitrate(size, fps) };
  let tracks: LocalTrack[] = [];
  try {
    tracks = await r.localParticipant.createScreenTracks({
      audio: SCREEN_AUDIO_CAPTURE as any,
      resolution: { width: q.width, height: q.height, frameRate: q.fps },
      // 'detail' keeps text sharp. 'motion' is for games, where smoothness matters more.
      contentHint: q.fps >= 60 ? 'motion' : 'detail',
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
      systemAudio: 'include',
    });
    if (room !== r) throw new Error('left');
    // Video and sound are published one by one, so each gets its own settings (the sound in stereo).
    for (const t of tracks) {
      if (t.kind === Track.Kind.Video) {
        await r.localParticipant.publishTrack(t, {
          source: Track.Source.ScreenShare,
          screenShareEncoding: { maxBitrate: q.bitrate, maxFramerate: q.fps, priority: 'high' },
          // Smaller extra copies for thumbnails and for friends whose connection can't take the full
          // stream. With only a 360p copy, anyone whose download was below the full stream's bitrate
          // (5 to 16 Mbps) fell all the way to 360p and stayed there: tested on a throttled 4 Mbps
          // link, the viewer sat on 360p for the whole call. A 720p copy in the middle catches them.
          screenShareSimulcastLayers: gpu ? gpuLayers(capturedSize(t, q), q.fps) : screenLayers(capturedSize(t, q), q.fps),
          simulcast: gpu ? capturedSize(t, q) >= 900 : true,
          // When bandwidth gets tight, drop frames before dropping sharpness (except for 60 fps games).
          degradationPreference: q.fps >= 60 ? 'balanced' : 'maintain-resolution',
          // VP8 by default. H.264 was tried for everyone in 1.11.2: in the desktop app it ran on the
          // CPU and only the 360p copy got through, at 0.1 Mbps. Now it's only the opt-in test above.
          // Friends whose app can't play H.264 get a VP8 copy (LiveKit's backup codec).
          videoCodec: gpu ? 'h264' : 'vp8',
          ...(gpu ? { backupCodec: { codec: 'vp8' as const } } : {}),
        });
        if (gpu) void reportEncoder(t);
      } else {
        await r.localParticipant.publishTrack(t, { source: Track.Source.ScreenShareAudio, ...SCREEN_AUDIO_PUBLISH });
      }
    }
    // Stopped from the "Stop sharing" bar while the sound was still starting: take the sound down too.
    if (!r.localParticipant.getTrackPublication(Track.Source.ScreenShare)) throw new Error('stopped');
    const safe = await loopFree(tracks);
    // Stopped or left while the app answered: undo the shield and the share.
    if (room !== r || !r.localParticipant.getTrackPublication(Track.Source.ScreenShare)) {
      void captureShield?.(false);
      throw new Error('stopped');
    }
    vset({ screen: true, shareLoopFree: safe });
    sounds.streamStart();
    emitFlags();
    bump();
  } catch (err) {
    if ((err as Error)?.message === 'stopped') {
      for (const t of tracks) {
        await r.localParticipant.unpublishTrack(t).catch(() => {});
        t.stop();
      }
      return;
    }
    // Undo a half-started share (say the sound published but the picture didn't).
    for (const t of tracks) {
      if (room === r && [...r.localParticipant.trackPublications.values()].some((pub) => pub.track === t)) await r.localParticipant.unpublishTrack(t).catch(() => {});
      t.stop();
    }
    if (room !== r) return;
    const name = (err as any)?.name;
    if (name === 'NotAllowedError' || name === 'AbortError') return; // user cancelled the picker
    toast(`Couldn’t share your screen: ${errorMessage(err)}`, 'error');
  }
}

type CaptureShield = (on: boolean) => Promise<'shielded' | 'window' | 'screen'>;
const captureShield: CaptureShield | undefined = (window as any).themoonDesktop?.captureShield;

/**
 * Can your own live preview be shown without filming itself? Yes when one window (not TheMoon) or a
 * browser tab is shared, or when the desktop app keeps its own window out of a whole-screen share.
 */
async function loopFree(tracks: LocalTrack[]): Promise<boolean> {
  if (captureShield) {
    try {
      const res = await captureShield(true);
      return res !== 'screen';
    } catch {
      return false;
    }
  }
  const video = tracks.find((t) => t.kind === Track.Kind.Video);
  const surface = (video?.mediaStreamTrack.getSettings() as any)?.displaySurface;
  // Only another tab is safe: a shared window may be the one TheMoon itself is in.
  return surface === 'browser';
}

/**
 * The extra copies, smallest first: 360p at 15 fps (thumbnails, very slow connections) and, when the
 * share is bigger than 720p, a 720p copy at up to 30 fps. The 720p copy costs the sharer some CPU
 * (about half of a 1080p encode), which is the price of not dropping slow friends to 360p.
 */
export function screenLayers(shortSide: number, fps: number) {
  const layers = [new VideoPreset(640, 360, 400_000, Math.min(fps, 15))];
  // Only when 720p is clearly smaller than what's shared (a small window gets no copy that's the same size).
  if (shortSide >= 900) layers.push(new VideoPreset(1280, 720, fps >= 60 ? 2_000_000 : 1_500_000, Math.min(fps, 30)));
  return layers;
}

/** For the graphics card test: one 720p copy, nothing smaller (graphics cards refuse tiny sizes). */
function gpuLayers(shortSide: number, fps: number) {
  return shortSide >= 900 ? [new VideoPreset(1280, 720, fps >= 60 ? 2_000_000 : 1_500_000, Math.min(fps, 30))] : [];
}

/** Tell the sharer, once, whether the graphics card really took the stream. */
async function reportEncoder(t: LocalTrack) {
  await new Promise((res) => setTimeout(res, 5000));
  try {
    const report = await t.sender?.getStats();
    let gpuUsed: boolean | undefined;
    let any = false;
    report?.forEach((s: any) => {
      if (s.type !== 'outbound-rtp' || s.kind !== 'video' || !s.framesEncoded) return;
      any = true;
      if (s.powerEfficientEncoder === false) gpuUsed = false;
      else if (s.powerEfficientEncoder === true && gpuUsed !== false) gpuUsed = true;
    });
    if (!any || gpuUsed === undefined) return;
    toast(gpuUsed ? 'Your graphics card is encoding your stream.' : 'Your graphics card didn’t take the stream, so the CPU is encoding it.', gpuUsed ? 'success' : 'error');
  } catch {
    /* best effort */
  }
}

/** The short side of what's really captured (a window can be smaller than the size picked in settings). */
function capturedSize(t: LocalTrack, q: { width: number; height: number }) {
  const set = t.mediaStreamTrack.getSettings();
  return set.width && set.height ? Math.min(set.width, set.height) : Math.min(q.width, q.height);
}

export async function stopScreenShare() {
  if (!room) return;
  await room.localParticipant.setScreenShareEnabled(false).catch(() => {});
  vset({ screen: false, seen: {}, shareLoopFree: false });
  void captureShield?.(false);
  sounds.streamStop();
  emitFlags();
  bump();
}

export function setUserVolume(userId: string, volume: number) {
  setPrefs((p) => ({ userVolumes: { ...p.userVolumes, [userId]: volume } }));
  applyAudio();
}

/** The volume of someone's stream sound (a game, a video), separate from their voice. */
export function setStreamVolume(userId: string, volume: number) {
  setPrefs((p) => ({ streamVolumes: { ...p.streamVolumes, [userId]: volume } }));
  applyAudio();
}

export async function switchDevice(kind: 'audioinput' | 'audiooutput' | 'videoinput', deviceId: string) {
  if (kind === 'audioinput') setPrefs({ inputDeviceId: deviceId });
  if (kind === 'audiooutput') setPrefs({ outputDeviceId: deviceId });
  if (kind === 'videoinput') setPrefs({ videoDeviceId: deviceId });
  if (!room) return;
  try {
    await room.switchActiveDevice(kind, deviceId);
  } catch (err) {
    toast(`Couldn’t switch device: ${errorMessage(err)}`, 'error');
  }
}

export async function enableAudioPlayback() {
  try {
    await room?.startAudio();
    vset({ needsAudioUnlock: false });
  } catch {
    /* ignore */
  }
}

export function signalPing(): number | null {
  const rtt = (room as any)?.engine?.client?.rtt;
  return typeof rtt === 'number' && rtt > 0 ? Math.round(rtt) : null;
}

/** Re-apply mic settings (after changing noise suppression etc.) */
export async function restartMic() {
  if (!room) return;
  const pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
  if (pub?.track) await room.localParticipant.unpublishTrack(pub.track).catch(() => {});
  await syncMic();
}

// ---- push to talk
// In the browser it works while the TheMoon tab is focused. In the desktop app it also works while
// you're in another window (a game, say): the app watches just that one key for us.
type GlobalPtt = { watch: (code: string | null) => void; onChange: (cb: (down: boolean) => void) => () => void };
const globalPtt: GlobalPtt | undefined = (window as any).themoonDesktop?.globalPtt;

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}
let pttRelease: ReturnType<typeof setTimeout> | null = null;
function pttHandler(down: boolean, code: string, target: EventTarget | null) {
  const p = getPrefs();
  if (p.inputMode !== 'ptt' || useVoice.getState().status === 'idle') return false;
  if (code !== p.pttKey) return false;
  const printable = /^(Key|Digit|Backquote|Minus|Equal|Bracket|Semicolon|Quote|Comma|Period|Slash|Backslash|Space)/.test(code);
  if (down && printable && isTyping(target)) return false;
  if (pttRelease) clearTimeout(pttRelease);
  pttRelease = null;
  if (down) {
    if (!useVoice.getState().pttDown) {
      vset({ pttDown: true });
      void syncMic();
    }
  } else if (useVoice.getState().pttDown) {
    pttRelease = setTimeout(() => {
      pttRelease = null;
      vset({ pttDown: false });
      void syncMic();
    }, p.pttReleaseDelay);
  }
  return true;
}
window.addEventListener('keydown', (e) => {
  if (!e.repeat && pttHandler(true, e.code, e.target)) e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  pttHandler(false, e.code, e.target);
});
window.addEventListener('mousedown', (e) => {
  if (e.button >= 3) pttHandler(true, `Mouse${e.button}`, null);
});
window.addEventListener('mouseup', (e) => {
  // preventDefault stops the browser's "back"/"forward" on the side mouse buttons
  if (e.button >= 3 && pttHandler(false, `Mouse${e.button}`, null)) e.preventDefault();
});
window.addEventListener('blur', () => {
  // The desktop app keeps hearing the key outside the window, so only the browser lets go here.
  if (globalPtt) return;
  if (pttRelease) clearTimeout(pttRelease);
  pttRelease = null;
  if (useVoice.getState().pttDown) {
    vset({ pttDown: false });
    void syncMic();
  }
});
if (globalPtt) {
  globalPtt.onChange((down) => {
    // While the window is focused the page hears the key itself; this also skips it while you type.
    const target = document.hasFocus() ? document.activeElement : null;
    pttHandler(down, getPrefs().pttKey, target);
  });
  // Only watch the key while it matters: in voice, with push to talk on.
  let watching: string | null = null;
  const updateWatch = () => {
    const p = getPrefs();
    const want = p.inputMode === 'ptt' && useVoice.getState().status !== 'idle' ? p.pttKey : null;
    if (want === watching) return;
    watching = want;
    globalPtt.watch(want);
  };
  useVoice.subscribe(updateWatch);
  usePrefs.subscribe(updateWatch);
}
usePrefs.subscribe((p, prev) => {
  if (p.inputMode !== prev.inputMode) void syncMic();
});

// ---- tell whoever is sharing what their stream really looks like here (size, fps, bitrate),
// so they see what friends get rather than what they picked.
const seenPrev = new Map<string, { frames: number; bytes: number; at: number }>();
setInterval(() => {
  const r = room;
  if (!r || useVoice.getState().status !== 'connected') {
    seenPrev.clear();
    return;
  }
  for (const rp of r.remoteParticipants.values()) {
    const pub = rp.getTrackPublication(Track.Source.ScreenShare);
    const receiver: RTCRtpReceiver | undefined = (pub?.track as any)?.receiver;
    if (!pub?.isSubscribed || !receiver) continue;
    void receiver
      .getStats()
      .then((report) => {
        report.forEach((st: any) => {
          if (st.type !== 'inbound-rtp' || st.kind !== 'video') return;
          const key = `${rp.identity}|${st.id}`;
          const now = performance.now();
          const cur = { frames: st.framesDecoded ?? 0, bytes: st.bytesReceived ?? 0, at: now };
          const before = seenPrev.get(key);
          seenPrev.set(key, cur);
          // Nothing new arrived (the stream is paused because it's off screen here): say nothing.
          if (!before || cur.bytes <= before.bytes) return;
          const secs = (now - before.at) / 1000;
          getSocket()?.emit('stream:seen', {
            to: rp.identity,
            width: st.frameWidth ?? 0,
            height: st.frameHeight ?? 0,
            fps: (cur.frames - before.frames) / secs,
            kbps: ((cur.bytes - before.bytes) * 8) / secs / 1000,
          });
        });
      })
      .catch(() => {});
  }
}, 3000);

// ---- mute and deafen shortcuts: Ctrl+Shift+M and Ctrl+Shift+D while you're in a call.
// In the desktop app they also work from other apps and games.
type VoiceHotkeys = { watch: (on: boolean) => void; onPress: (cb: (action: 'mute' | 'deafen') => void) => () => void };
const voiceHotkeys: VoiceHotkeys | undefined = (window as any).themoonDesktop?.voiceHotkeys;
const lastHotkey = { mute: 0, deafen: 0 };
function hotkey(action: 'mute' | 'deafen') {
  if (useVoice.getState().status === 'idle' || !getPrefs().voiceHotkeys) return;
  // Holding the keys can repeat the press, and the app and the page can both hear one press:
  // act once, then wait for a short gap with no presses before acting again.
  const now = Date.now();
  const recent = now - lastHotkey[action] < 500;
  lastHotkey[action] = now;
  if (recent) return;
  void (action === 'mute' ? toggleMute() : toggleDeafen());
}
window.addEventListener('keydown', (e) => {
  if (e.repeat || !(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey) return;
  const action = e.code === 'KeyM' ? 'mute' : e.code === 'KeyD' ? 'deafen' : null;
  if (!action || useVoice.getState().status === 'idle' || !getPrefs().voiceHotkeys) return;
  e.preventDefault();
  hotkey(action);
});
if (voiceHotkeys) {
  voiceHotkeys.onPress(hotkey);
  let watching = false;
  const updateHotkeys = () => {
    const want = useVoice.getState().status !== 'idle' && getPrefs().voiceHotkeys;
    if (want === watching) return;
    watching = want;
    voiceHotkeys.watch(want);
  };
  useVoice.subscribe(updateHotkeys);
  usePrefs.subscribe(updateHotkeys);
}

// ---- socket hooks: re-announce after reconnect; obey server "leave" orders
setVoiceHooks({
  onReady: () => {
    const s = useVoice.getState();
    if (s.status === 'idle' || !s.channelId) return;
    getSocket()?.emit(
      'voice:join',
      { channelId: s.channelId, rejoin: true, selfMute: s.selfMute, selfDeaf: s.selfDeaf, selfVideo: s.camera, selfStream: s.screen },
      (ack) => {
        if (!ack.ok) {
          cleanup(false);
          toast(ack.error ?? 'You were disconnected from voice.');
        }
      },
    );
  },
  onStreamSeen: ({ from, ...seen }) => {
    if (!useVoice.getState().screen) return;
    vset((s) => ({ seen: { ...s.seen, [from]: { ...seen, at: Date.now() } } }));
  },
  onForceLeave: (reason) => {
    if (useVoice.getState().status === 'idle') return;
    joinSeq++;
    cleanup(false);
    toast(reason);
  },
});

export { ring };
