import { useNavigate } from 'react-router';
import { HeadphoneOff, MicOff, MonitorUp, Video } from 'lucide-react';
import { cn } from '../../lib/format';
import { displayName, jsonEq, useStore, type State } from '../../lib/store';
import { joinVoice, useVoice } from '../../voice/voice';
import { sortChannels } from '../layout/bits';
import type { LiveRoom } from '../layout/convo';

// Shared by both ways of drawing live rooms on home: halos (Cinematic night) and cards (Quiet luxury, Simple).

export const roomPath = (r: { id: string; guildId: string | null }) => (r.guildId ? `/channels/${r.guildId}/${r.id}` : `/channels/@me/${r.id}`);

/** You and your friends first (you at the very front), then everyone else. */
export function usePeopleOrder(room: LiveRoom) {
  return useStore((s) => {
    const meId = s.me?.id;
    const friend = (id: string) => id === meId || s.relationships[id]?.type === 'friend';
    return [...room.people].sort((a, b) => (a === meId ? -1 : b === meId ? 1 : Number(friend(b)) - Number(friend(a))));
  }, jsonEq);
}

/** "Nour is talking, Salma has the camera on". Who's talking is known only in your own room. */
export function useRoomLine(room: LiveRoom) {
  const speaking = useVoice((v) => (v.channelId === room.id ? Object.keys(v.speaking).filter((id) => v.speaking[id] && room.people.includes(id)) : []), jsonEq);
  return useStore((s) => {
    const name = (id: string) => displayName(s, id, room.guildId);
    const parts: string[] = [];
    if (speaking.length === 1) parts.push(`${name(speaking[0])} is talking`);
    else if (speaking.length > 1) parts.push(`${name(speaking[0])} and ${speaking.length === 2 ? name(speaking[1]) : `${speaking.length - 1} others`} are talking`);
    const cam = room.people.find((id) => s.voice[id]?.selfVideo);
    const screen = room.people.find((id) => s.voice[id]?.selfStream);
    if (screen) parts.push(`${name(screen)} is sharing their screen`);
    else if (cam) parts.push(`${name(cam)} has the camera on`);
    return parts.join(', ');
  });
}

export function useSpeaking(id: string) {
  return useVoice((s) => !!s.speaking[id]);
}

/** Muted, deafened, camera or screen: one small badge on a face. */
export function FaceFlag({ id, className }: { id: string; className?: string }) {
  const flag = useStore((s) => {
    const v = s.voice[id];
    return !v ? null : v.selfDeaf ? 'deaf' : v.selfMute ? 'mute' : v.selfStream ? 'screen' : v.selfVideo ? 'camera' : null;
  });
  if (!flag) return null;
  const label = flag === 'deaf' ? 'Deafened' : flag === 'mute' ? 'Muted' : flag === 'screen' ? 'Sharing their screen' : 'Camera on';
  return (
    <span className={cn('face-flag', flag === 'deaf' || flag === 'mute' ? 'is-off' : '', className)} role="img" aria-label={label} title={label}>
      {flag === 'deaf' ? <HeadphoneOff strokeWidth={2.4} /> : flag === 'mute' ? <MicOff strokeWidth={2.4} /> : flag === 'screen' ? <MonitorUp strokeWidth={2.2} /> : <Video strokeWidth={2.2} />}
    </span>
  );
}

/** Opens the room, and joins it unless you're already there. */
export function useJoin() {
  const navigate = useNavigate();
  return (room: { id: string; guildId: string | null }, mine: boolean) => {
    navigate(roomPath(room));
    if (!mine) void joinVoice(room.id);
  };
}

export function useJoinStatus(id: string) {
  return useVoice((s) => (s.channelId === id ? s.status : 'idle'));
}

/** Friends who are online right now, for the quiet state. */
export function useFriendsAround(max = 6) {
  return useStore(
    (s) =>
      Object.values(s.relationships)
        .filter((r) => r.type === 'friend' && (s.presences[r.userId] ?? 'offline') !== 'offline')
        .map((r) => r.userId)
        .slice(0, max),
    jsonEq,
  );
}

/** Your friends, whoever is on or not. */
export function useFriends(max = 6) {
  return useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'friend').map((r) => r.userId).slice(0, max), jsonEq);
}

export interface RoomRef {
  id: string;
  guildId: string;
  name: string;
  where: string;
}

/** Rooms you could open: the first room of each of your spaces, in your order. */
export function yourRooms(s: State, max = 3): RoomRef[] {
  const out: RoomRef[] = [];
  for (const gid of s.guildOrder) {
    const g = s.guilds[gid];
    if (!g) continue;
    const rooms = sortChannels(Object.values(s.channels).filter((c) => c.guildId === gid && c.type === 'voice'));
    if (rooms[0]) out.push({ id: rooms[0].id, guildId: gid, name: rooms[0].name, where: g.name });
    if (out.length >= max) break;
  }
  return out;
}

/** Every room in your spaces, in your order (each space's first room before the second ones). */
export function useAllRooms(max = 6) {
  return useStore((s) => {
    const first = yourRooms(s, max);
    const rest: RoomRef[] = [];
    for (const gid of s.guildOrder) {
      const g = s.guilds[gid];
      if (!g) continue;
      const own = sortChannels(Object.values(s.channels).filter((c) => c.guildId === gid && c.type === 'voice'));
      rest.push(...own.slice(1).map((c) => ({ id: c.id, guildId: gid, name: c.name, where: g.name })));
    }
    return [...first, ...rest].slice(0, max);
  }, jsonEq);
}

export function useYourRooms(max = 3) {
  return useStore((s) => yourRooms(s, max), jsonEq);
}

/** "Yassine, Salma, Ines and Omar" */
export function nameList(names: string[], max = 4) {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length > max) return `${names.slice(0, max - 1).join(', ')} and ${names.length - max + 1} others`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function useNames(ids: string[]) {
  return useStore((s) => ids.map((id) => displayName(s, id, null)), jsonEq);
}

export const peopleCount = (n: number) => (n === 1 ? '1 person' : `${n} people`);
