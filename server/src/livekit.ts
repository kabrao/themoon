import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { Permissions, hasPermission } from '../../shared/types';
import { config } from './config';
import { log } from './lib/log';

let rooms: RoomServiceClient | null = null;
function roomService(): RoomServiceClient | null {
  if (!config.livekit.enabled) return null;
  rooms ??= new RoomServiceClient(config.livekit.internalUrl, config.livekit.apiKey, config.livekit.apiSecret);
  return rooms;
}

/**
 * A short-lived token that lets one user join exactly one voice room. It only has to be valid when
 * they connect: LiveKit hands connected people fresh tokens by itself. Keeping it short means someone
 * who is kicked, banned or removed from a group can't reuse it to get back into the call.
 */
export async function createVoiceToken(opts: { userId: string; name: string; channelId: string; perms: number }) {
  const sources: TrackSource[] = [];
  if (hasPermission(opts.perms, Permissions.SPEAK)) sources.push(TrackSource.MICROPHONE);
  if (hasPermission(opts.perms, Permissions.VIDEO)) {
    sources.push(TrackSource.CAMERA, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO);
  }
  const at = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, {
    identity: opts.userId,
    name: opts.name,
    ttl: '10m',
  });
  at.addGrant({
    room: opts.channelId,
    roomJoin: true,
    canSubscribe: true,
    canPublish: sources.length > 0,
    canPublishSources: sources,
    // The app sends nothing over LiveKit data messages, so nobody gets to.
    canPublishData: false,
    canUpdateOwnMetadata: false,
  });
  return at.toJwt();
}

/** Kick someone out of a voice room (kicked from server, banned, "disconnect" by a mod). */
export async function removeFromVoiceRoom(channelId: string, userId: string) {
  const svc = roomService();
  if (!svc) return;
  try {
    await svc.removeParticipant(channelId, userId);
  } catch (err: any) {
    // "participant not found" is normal if they already left
    if (!/not found|404/i.test(String(err?.message ?? err))) log.warn('livekit removeParticipant failed', String(err));
  }
}

export async function deleteVoiceRoom(channelId: string) {
  const svc = roomService();
  if (!svc) return;
  try {
    await svc.deleteRoom(channelId);
  } catch {
    /* room may not exist */
  }
}
