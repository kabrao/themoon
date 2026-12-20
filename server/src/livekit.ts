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
/** What someone may send in a room: mic needs Speak, camera and screen share need Camera and screen share. */
function publishSources(perms: number): TrackSource[] {
  const sources: TrackSource[] = [];
  if (hasPermission(perms, Permissions.SPEAK)) sources.push(TrackSource.MICROPHONE);
  if (hasPermission(perms, Permissions.VIDEO)) {
    sources.push(TrackSource.CAMERA, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO);
  }
  return sources;
}

export async function createVoiceToken(opts: { userId: string; name: string; channelId: string; perms: number }) {
  const sources = publishSources(opts.perms);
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

/**
 * Apply new permissions to someone already in a room (a role was changed or taken away). LiveKit
 * stops any track they're no longer allowed to send, and its token refreshes carry the new grants.
 */
export async function updateVoicePermissions(channelId: string, userId: string, perms: number) {
  const svc = roomService();
  if (!svc) return;
  const sources = publishSources(perms);
  try {
    await svc.updateParticipant(channelId, userId, {
      permission: {
        canSubscribe: true,
        canPublish: sources.length > 0,
        canPublishSources: sources,
        canPublishData: false,
        canUpdateMetadata: false,
      },
    });
  } catch (err: any) {
    const missing = err?.status === 404 || err?.code === 'not_found' || /not found|does not exist|404/i.test(String(err?.message ?? err));
    if (!missing) log.warn('livekit updateParticipant failed', String(err));
  }
}

/** Kick someone out of a voice room (kicked from server, banned, "disconnect" by a mod). */
export async function removeFromVoiceRoom(channelId: string, userId: string) {
  const svc = roomService();
  if (!svc) return;
  try {
    await svc.removeParticipant(channelId, userId);
  } catch (err: any) {
    // "participant not found" is normal if they already left
    const missing = err?.status === 404 || err?.code === 'not_found' || /not found|does not exist|404/i.test(String(err?.message ?? err));
    if (!missing) log.warn('livekit removeParticipant failed', String(err));
  }
}

/**
 * Kick someone out of several voice rooms at once (best effort). Used when they lose access to a
 * space or a group: they may hold a voice token without the app knowing they're in the call.
 */
export async function removeFromVoiceRooms(channelIds: Iterable<string>, userId: string) {
  await Promise.all([...new Set(channelIds)].map((id) => removeFromVoiceRoom(id, userId)));
}

/**
 * Kick someone out of every voice room they could be in (account disabled or deleted). Asks LiveKit
 * which rooms are open; if that fails, uses the rooms from fallback() instead. known: rooms to always try.
 */
export async function removeFromAllVoiceRooms(userId: string, known: Iterable<string>, fallback: () => Promise<string[]>) {
  const svc = roomService();
  if (!svc) return;
  const ids = new Set(known);
  try {
    for (const r of await svc.listRooms()) if (r.name) ids.add(r.name);
  } catch (err) {
    log.warn('livekit listRooms failed, trying every room they could be in', String(err));
    for (const id of await fallback().catch(() => [])) ids.add(id);
  }
  await removeFromVoiceRooms(ids, userId);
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
