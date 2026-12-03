import type { CustomEmoji, Guild, PublicUser } from './types';

export function avatarUrl(u: Pick<PublicUser, 'avatar' | 'avatarAnimated'> | null | undefined, animate = false): string | null {
  if (!u?.avatar) return null;
  return `/files/${u.avatar}${u.avatarAnimated && !animate ? '_s' : ''}.webp`;
}

export function bannerUrl(u: Pick<PublicUser, 'banner' | 'bannerAnimated'> | null | undefined, animate = true): string | null {
  if (!u?.banner) return null;
  return `/files/${u.banner}${u.bannerAnimated && !animate ? '_s' : ''}.webp`;
}

export function guildIconUrl(g: Pick<Guild, 'icon' | 'iconAnimated'> | null | undefined, animate = false): string | null {
  if (!g?.icon) return null;
  return `/files/${g.icon}${g.iconAnimated && !animate ? '_s' : ''}.webp`;
}

export function emojiUrl(id: string, animated: boolean, animate = true): string {
  return `/files/emojis/${id}${animated && !animate ? '_s' : ''}.webp`;
}

export function customEmojiToken(e: Pick<CustomEmoji, 'id' | 'name' | 'animated'>): string {
  return `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`;
}

export const CUSTOM_EMOJI_RE = /^<(a?):([A-Za-z0-9_]{2,32}):(\d{1,20})>$/;

export function parseCustomEmoji(token: string): { animated: boolean; name: string; id: string } | null {
  const m = CUSTOM_EMOJI_RE.exec(token);
  return m ? { animated: m[1] === 'a', name: m[2], id: m[3] } : null;
}

export function inviteUrl(code: string): string {
  return `${location.origin}/invite/${code}`;
}

/** Stable color for users without an avatar (from their id) */
const PALETTE = ['#7d8cff', '#5ed3a2', '#f2b45c', '#ef6474', '#b58cff', '#5cc6f2', '#e98fd0', '#9fd35e'];
export function idColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
