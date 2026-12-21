import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { AudioLines } from 'lucide-react';
import { cn } from '../../lib/format';
import { displayName, jsonEq, useStore, type State } from '../../lib/store';
import type { Message } from '../../lib/types';
import { openDm } from '../profile/ProfilePopout';

/**
 * The wall (home feel "fridge"): a loose handful of what friends shared lately, like the photos and
 * notes on a fridge door at night. Photos and GIFs posted in your chats become small prints, a line
 * someone pinned or everyone reacted to becomes a little note, and a friend's music shows as a
 * ticket. Everything comes from chats already loaded for All chats (no extra requests), so you only
 * ever see what you can read. Six to ten things, never more. Tilts come from the message id, so the
 * wall looks the same every time you come home. Click anything to open it in its chat.
 */

const MAX_ITEMS = 9;
const MAX_PRINTS = 6;
const MAX_NOTES = 2;
const RECENT_MS = 14 * 24 * 3600_000;

type Print = { kind: 'print'; key: string; id: string; channelId: string; guildId: string | null; src: string; full: string; ratio: number; gif: boolean; by: string; where: string; text: string };
type Note = { kind: 'note'; key: string; id: string; channelId: string; guildId: string | null; text: string; by: string; where: string; pinned: boolean };
type Ticket = { kind: 'ticket'; key: string; userId: string; name: string; title: string; artist: string };
type Item = Print | Note | Ticket;

/** A stable number in [0, 1) from a string (FNV-1a), so a message always gets the same tilt. */
function seed(s: string, salt = 0) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

const newer = (a: string, b: string) => (a.length !== b.length ? a.length > b.length : a > b);

function whereOf(s: State, channelId: string) {
  const c = s.channels[channelId];
  if (!c) return '';
  if (c.type === 'dm') return 'your chat';
  if (c.type === 'group_dm') return c.name || 'your group';
  return c.name;
}

function wallItems(s: State): Item[] {
  const meId = s.me?.id;
  const since = Date.now() - RECENT_MS;
  const prints: Print[] = [];
  const notes: Note[] = [];
  for (const [channelId, cm] of Object.entries(s.messages)) {
    if (!s.channels[channelId]) continue;
    for (const m of cm.items as Message[]) {
      if (!/^\d+$/.test(m.id) || !m.authorId || s.blocked[m.authorId]) continue;
      if (Date.parse(m.createdAt) < since) continue;
      const by = m.authorId === meId ? 'You' : displayName(s, m.authorId, m.guildId);
      const where = whereOf(s, channelId);
      const pic = m.attachments.find((a) => a.contentType.startsWith('image/') && !a.spoiler && a.width && a.height);
      if (pic) {
        prints.push({
          kind: 'print',
          key: `p${m.id}`,
          id: m.id,
          channelId,
          guildId: m.guildId,
          src: pic.previewUrl ?? pic.url,
          full: pic.url,
          ratio: pic.width! / pic.height!,
          gif: pic.contentType === 'image/gif',
          by,
          where,
          text: m.content.slice(0, 80),
        });
        continue;
      }
      const gif = m.embeds.find((e) => e.type === 'gif');
      if (gif) {
        prints.push({ kind: 'print', key: `p${m.id}`, id: m.id, channelId, guildId: m.guildId, src: gif.preview, full: gif.gif, ratio: gif.width && gif.height ? gif.width / gif.height : 1.4, gif: true, by, where, text: m.content.slice(0, 80) });
        continue;
      }
      // a line worth keeping: pinned, or three or more reactions. Short, plain text only.
      const loved = m.reactions.reduce((n, r) => n + r.userIds.length, 0) >= 3;
      const text = m.content.trim();
      if ((m.pinned || loved) && m.type !== 'pin' && text.length >= 8 && text.length <= 84 && !/[<`*_~|]|https?:/.test(text) && !m.attachments.length) {
        notes.push({ kind: 'note', key: `n${m.id}`, id: m.id, channelId, guildId: m.guildId, text, by, where, pinned: m.pinned });
      }
    }
  }
  prints.sort((a, b) => (newer(a.id, b.id) ? -1 : 1));
  notes.sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : newer(a.id, b.id) ? -1 : 1));

  const tickets: Ticket[] = [];
  for (const [userId, a] of Object.entries(s.activities)) {
    if (userId === meId || a.kind !== 'listening' || !a.title) continue;
    if (s.relationships[userId]?.type !== 'friend') continue;
    tickets.push({ kind: 'ticket', key: `t${userId}`, userId, name: displayName(s, userId, null), title: a.title, artist: a.by });
    break;
  }

  const p = prints.slice(0, MAX_PRINTS);
  const n = notes.slice(0, MAX_NOTES);
  // newest print first, a note after the second and the fifth, the music in the middle
  const out: Item[] = [];
  p.forEach((it, i) => {
    out.push(it);
    if (i === 1 && n[0]) out.push(n[0]);
    if (i === 3 && tickets[0]) out.push(tickets[0]);
    if (i === 4 && n[1]) out.push(n[1]);
  });
  if (p.length <= 1 && n[0]) out.push(n[0]);
  if (p.length <= 3 && tickets[0]) out.push(tickets[0]);
  if (p.length <= 4 && n[1]) out.push(n[1]);
  return out.slice(0, MAX_ITEMS);
}

/** How big each thing is on the wall at zoom 1, before it overlaps its neighbours. */
function sizeOf(it: Item, h: number) {
  if (it.kind === 'print') {
    const r = Math.max(0.68, Math.min(1.6, it.ratio));
    const k = 0.86 + seed(it.id, 7) * 0.28; // a little variety in size
    const ph = Math.round(h * k * (r < 1 ? 1.08 : 0.92));
    return { w: Math.round(ph * r) + 10, h: ph + 10 };
  }
  // words keep their size on a short wall, so they stay readable
  const t = Math.max(h, 90);
  if (it.kind === 'note') return { w: Math.round(t * 1.5), h: Math.round(t * 0.86) };
  return { w: Math.round(t * 1.56), h: Math.round(t * 0.8) };
}

interface Placed {
  it: Item;
  w: number;
  h: number;
  x: number;
  y: number;
}

/**
 * Desktop: two loose rows that zigzag (one up, the next down), each overlapping the one before,
 * squeezed or spread to fill the room. If even squeezed they don't fit, the oldest go.
 */
function arrange(sized: { it: Item; w: number; h: number }[], W: number, H: number): Placed[] {
  // where each one hangs, from the top (0) to the bottom (1) of the wall: mostly up-down, never a grid
  const ROWS = [0.04, 0.92, 0.3, 1, 0.08, 0.7, 0.0, 0.96, 0.42];
  const paper = (s?: { it: Item }) => !!s && s.it.kind !== 'print';
  // a note or the ticket is never covered much: the things beside it keep a little more distance
  const weight = (list: typeof sized, i: number) => list[i].w * (paper(list[i]) || paper(list[i + 1]) ? 1.3 : 1);
  let list = sized;
  while (list.length > 3) {
    const before = list.slice(0, -1).reduce((n, _, i) => n + weight(list, i), 0);
    if ((W - list[list.length - 1].w) / before >= 0.48) break;
    list = list.slice(0, -1);
  }
  const before = list.slice(0, -1).reduce((n, _, i) => n + weight(list, i), 0);
  const step = Math.min(0.8, Math.max(0.4, (W - list[list.length - 1].w) / Math.max(1, before)));
  const span = before * step + list[list.length - 1].w;
  let x = Math.max(0, W - span); // fewer things: they sit at the right, by the window's edge
  return list.map((s, i) => {
    const t = ROWS[i % ROWS.length];
    const y = (H - s.h) * t + (seed(s.it.key, 5) * 2 - 1) * 4;
    const at = { ...s, x: Math.round(x), y: Math.round(Math.min(H - s.h, Math.max(0, y))) };
    x += weight(list, i) * step;
    return at;
  });
}

export function Wall({ className, phone }: { className?: string; phone?: boolean }) {
  const items = useStore(wallItems, jsonEq);
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const enough = items.length >= 3;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || phone) return;
    const row = el.firstElementChild as HTMLElement; // the list, inside the wall's padding
    const measure = () => setRoom((r) => (r.w === row.clientWidth && r.h === row.clientHeight ? r : { w: row.clientWidth, h: row.clientHeight }));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [phone, enough]);

  if (!enough) return null;

  // a shorter wall (Quiet luxury and Simple keep their band low) gets smaller prints, so the two rows still breathe
  const base = phone ? 100 : Math.round(Math.min(92, Math.max(64, room.h * 0.56)));
  const sized = items.map((it) => ({ it, ...sizeOf(it, base) }));
  const placed: (Placed | (typeof sized)[number])[] = phone ? sized : room.w ? arrange(sized, room.w, room.h) : [];

  return (
    <section ref={box} className={cn('wall', phone && 'is-phone', className)} aria-label="Lately, from your chats">
      <ul className="wall-row">
        {placed.map((p, i) => {
          const { it, w, h } = p;
          const paper = it.kind !== 'print';
          return (
            <li
              key={it.key}
              className="wall-slot"
              style={
                {
                  width: w,
                  height: h,
                  ...('x' in p ? { position: 'absolute', left: p.x, top: p.y } : null),
                  // words stay readable: notes and the ticket sit on top of the prints around them
                  zIndex: paper ? 12 : 1 + Math.round(seed(it.key, 3) * 8),
                  '--tilt': `${((seed(it.key, 1) * 2 - 1) * (paper ? 2 : 3)).toFixed(2)}deg`,
                  '--dy': phone ? `${Math.round((seed(it.key, 2) * 2 - 1) * 6) + (i % 2 ? 6 : -6)}px` : '0px',
                } as React.CSSProperties
              }
            >
              {it.kind === 'print' ? <PrintItem it={it} /> : it.kind === 'note' ? <NoteItem it={it} /> : <TicketItem it={it} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function useOpen(channelId: string, guildId: string | null, messageId: string) {
  const navigate = useNavigate();
  return () => {
    navigate(guildId ? `/channels/${guildId}/${channelId}` : `/channels/@me/${channelId}`);
    // the chat needs a moment to mount before it can scroll to the message
    for (const t of [350, 900]) setTimeout(() => window.dispatchEvent(new CustomEvent('themoon:jump', { detail: { channelId, messageId } })), t);
  };
}

function PrintItem({ it }: { it: Print }) {
  const open = useOpen(it.channelId, it.guildId, it.id);
  return (
    <button onClick={open} className="wall-item wall-print press" aria-label={`${it.gif ? 'GIF' : 'Photo'} from ${it.by} in ${it.where}${it.text ? `: ${it.text}` : ''}`}>
      <span className="wall-photo">{it.gif ? <StillGif src={it.full} /> : <img src={it.src} alt="" loading="lazy" decoding="async" draggable={false} />}</span>
      <span className="wall-cap" aria-hidden>
        <b>{it.by}</b> in {it.where}
      </span>
    </button>
  );
}

/**
 * A GIF holds still on the wall (only "someone is talking" and typing ever loop) and plays while
 * you point at it: its first frame is drawn once into a canvas that sits over the moving picture.
 */
function StillGif({ src }: { src: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [still, setStill] = useState(false);
  useEffect(() => setStill(false), [src]);
  return (
    <>
      <img
        src={src}
        alt=""
        draggable={false}
        crossOrigin="anonymous"
        onLoad={(e) => {
          const img = e.currentTarget;
          const c = canvas.current;
          if (!c) return;
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          try {
            c.getContext('2d')?.drawImage(img, 0, 0);
            setStill(true);
          } catch {
            /* a picture from another site that won't let us read it: it just plays */
          }
        }}
      />
      <canvas ref={canvas} className={cn('wall-still', still && 'is-ready')} aria-hidden />
      <span className="wall-gif" aria-hidden>
        GIF
      </span>
    </>
  );
}

function NoteItem({ it }: { it: Note }) {
  const open = useOpen(it.channelId, it.guildId, it.id);
  return (
    <button onClick={open} className="wall-item wall-note press" aria-label={`${it.by} said: ${it.text}. In ${it.where}`}>
      <span className="wall-quote font-display">{it.text}</span>
      <span className="wall-by">
        {it.by}, in {it.where}
      </span>
    </button>
  );
}

function TicketItem({ it }: { it: Ticket }) {
  const navigate = useNavigate();
  return (
    <button onClick={() => void openDm(it.userId, navigate)} className="wall-item wall-ticket press" aria-label={`${it.name} is listening to ${it.title}${it.artist ? ` by ${it.artist}` : ''}. Message ${it.name}`}>
      <span className="wall-ticket-head">
        <AudioLines size={13} aria-hidden />
        {it.name} is listening to
      </span>
      <span className="wall-ticket-title font-display">{it.title}</span>
      {it.artist ? <span className="wall-ticket-by">{it.artist}</span> : null}
    </button>
  );
}
