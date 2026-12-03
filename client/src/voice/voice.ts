import {
  ConnectionQuality,
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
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
import { ring, sounds, unlockAudio } from '../lib/sounds';
import { getState } from '../lib/store';
import { toast } from '../lib/ui';

export type ScreenQuality = '720p30' | '1080p30' | '1080p60' | '1440p30';

export const SCREEN_PRESETS: Record<ScreenQuality, { label: string; width: number; height: number; fps: number; bitrate: number }> = {
  '720p30': { label: '720p, 30 fps', width: 1280, height: 720, fps: 30, bitrate: 1_800_000 },
  '1080p30': { label: '1080p, 30 fps', width: 1920, height: 1080, fps: 30, bitrate: 3_500_000 },
  '1080p60': { label: '1080p, 60 fps (games)', width: 1920, height: 1080, fps: 60, bitrate: 6_000_000 },
  '1440p30': { label: '1440p, 30 fps', width: 2560, height: 1440, fps: 30, bitrate: 6_000_000 },
};

interface VoiceUI {
  status: 'idle' | 'connecting' | 'connected' | 'reconnecting';
  channelId: string | null;
  guildId: string | null;
  selfMute: boolean;
  selfDeaf: boolean;
  camera: boolean;
  screen: boolean;
  pttDown: boolean;
  needsAudioUnlock: boolean;
  joinedAt: number | null;
  /** bumps whenever participants/tracks change so views re-render */
  version: number;
  speaking: Record<string, boolean>;
  quality: Record<string, ConnectionQuality>;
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
  needsAudioUnlock: false,
  joinedAt: null,
  version: 0,
  speaking: {},
  quality: {},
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

function volumeFor(identity: string): number {
  const v = getPrefs().userVolumes[identity];
  return typeof v === 'number' ? Math.max(0, Math.min(1, v)) : 1;
}

function applyAudio() {
  const deaf = useVoice.getState().selfDeaf;
  for (const [key, el] of audioEls) {
    const identity = key.split('|')[0];
    el.muted = deaf;
    el.volume = volumeFor(identity);
  }
}

function attachAudio(track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) {
  if (track.kind !== Track.Kind.Audio) return;
  const key = `${p.identity}|${pub.trackSid}`;
  audioEls.get(key)?.remove();
  const el = track.attach();
  el.setAttribute('data-voice', key);
  host().appendChild(el);
  audioEls.set(key, el);
  applyAudio();
}

function detachAudio(track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) {
  const key = `${p.identity}|${pub.trackSid}`;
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

function micConstraints() {
  const p = getPrefs();
  return {
    deviceId: p.inputDeviceId && p.inputDeviceId !== 'default' ? p.inputDeviceId : undefined,
    echoCancellation: p.echoCancellation,
    noiseSuppression: p.noiseSuppression,
    autoGainControl: p.autoGainControl,
  };
}

/** Is the mic actually sending right now? (voice activity mode: not muted; PTT: key held) */
function micShouldSend(): boolean {
  const s = useVoice.getState();
  if (s.selfMute || s.selfDeaf) return false;
  if (getPrefs().inputMode === 'ptt') return s.pttDown;
  return true;
}

async function syncMic() {
  if (!room || useVoice.getState().status === 'idle') return;
  const send = micShouldSend();
  try {
    await room.localParticipant.setMicrophoneEnabled(send, micConstraints());
  } catch (err) {
    vset({ selfMute: true });
    emitFlags();
    toast(micError(err), 'error');
  }
}

function micError(err: unknown): string {
  const name = (err as any)?.name;
  if (name === 'NotAllowedError') return 'Microphone access is blocked. Allow it in your browser’s site settings.';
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
      if (pub.source === Track.Source.ScreenShare && useVoice.getState().screen) {
        vset({ screen: false });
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
      else if (reason === DisconnectReason.ROOM_DELETED) msg = 'The voice channel was closed.';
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
      adaptiveStream: true,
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
        dtx: true,
        red: true,
        videoCodec: 'vp8',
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
    const flags = useVoice.getState();
    const ack = await getSocket()
      ?.timeout(8000)
      .emitWithAck('voice:join', { channelId, selfMute: flags.selfMute, selfDeaf: flags.selfDeaf, selfVideo: false, selfStream: false })
      .catch(() => ({ ok: false, error: 'The server didn’t answer.' }));
    if (ack && !ack.ok) {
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
    await room.localParticipant.setCameraEnabled(on, {
      resolution: VideoPresets.h720.resolution,
      deviceId: getPrefs().videoDeviceId || undefined,
    });
    vset({ camera: on });
    emitFlags();
    bump();
  } catch (err) {
    const name = (err as any)?.name;
    toast(
      name === 'NotAllowedError'
        ? 'Camera access is blocked. Allow it in your browser’s site settings.'
        : name === 'NotFoundError'
          ? 'No camera found.'
          : `Camera problem: ${errorMessage(err)}`,
      'error',
    );
  }
}

export async function startScreenShare(quality: ScreenQuality = getPrefs().screenQuality) {
  if (!room) return;
  const q = SCREEN_PRESETS[quality];
  setPrefs({ screenQuality: quality });
  try {
    await room.localParticipant.setScreenShareEnabled(
      true,
      {
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        resolution: { width: q.width, height: q.height, frameRate: q.fps },
        contentHint: q.fps >= 60 ? 'motion' : 'detail',
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
        systemAudio: 'include',
      },
      {
        screenShareEncoding: { maxBitrate: q.bitrate, maxFramerate: q.fps },
        videoCodec: 'vp8',
      },
    );
    vset({ screen: true });
    sounds.streamStart();
    emitFlags();
    bump();
  } catch (err) {
    const name = (err as any)?.name;
    if (name === 'NotAllowedError' || name === 'AbortError') return; // user cancelled the picker
    toast(`Couldn’t share your screen: ${errorMessage(err)}`, 'error');
  }
}

export async function stopScreenShare() {
  if (!room) return;
  await room.localParticipant.setScreenShareEnabled(false).catch(() => {});
  vset({ screen: false });
  sounds.streamStop();
  emitFlags();
  bump();
}

export function setUserVolume(userId: string, volume: number) {
  setPrefs((p) => ({ userVolumes: { ...p.userVolumes, [userId]: volume } }));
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

// ---- push to talk (works while the app window is focused)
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
  if (printable && isTyping(target)) return false;
  if (pttRelease) clearTimeout(pttRelease);
  if (down) {
    if (!useVoice.getState().pttDown) {
      vset({ pttDown: true });
      void syncMic();
    }
  } else {
    pttRelease = setTimeout(() => {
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
  if (e.button >= 3) pttHandler(false, `Mouse${e.button}`, null);
});
window.addEventListener('blur', () => {
  if (useVoice.getState().pttDown) {
    vset({ pttDown: false });
    void syncMic();
  }
});
usePrefs.subscribe((p, prev) => {
  if (p.inputMode !== prev.inputMode) void syncMic();
});

// ---- socket hooks: re-announce after reconnect; obey server "leave" orders
setVoiceHooks({
  onReady: () => {
    const s = useVoice.getState();
    if (s.status === 'idle' || !s.channelId) return;
    getSocket()?.emit(
      'voice:join',
      { channelId: s.channelId, selfMute: s.selfMute, selfDeaf: s.selfDeaf, selfVideo: s.camera, selfStream: s.screen },
      (ack) => {
        if (!ack.ok) {
          cleanup(false);
          toast(ack.error ?? 'You were disconnected from voice.');
        }
      },
    );
  },
  onForceLeave: (reason) => {
    if (useVoice.getState().status === 'idle') return;
    joinSeq++;
    cleanup(false);
    toast(reason);
  },
});

export { ring };
