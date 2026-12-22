import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { create } from 'zustand';
import { ChevronRight, Headphones, Mic, Phone, UserPlus, Video } from 'lucide-react';
import { cn, formatDate } from '../../lib/format';
import { can, guildPerms } from '../../lib/perms';
import { displayName, dmName, jsonEq, useStore, type State } from '../../lib/store';
import { Permissions, type Channel } from '../../lib/types';
import { openModal, openSheet } from '../../lib/ui';
import { joinVoice } from '../../voice/voice';
import { Avatar, GuildIcon, statusLabel } from '../Avatar';
import { HaloRoom, Orbit, angles, useSize } from '../home/HaloRooms';
import { useAllRooms } from '../home/rooms';
import { CountBadge, GroupIcon } from '../layout/bits';
import { ConvoGlyph } from '../layout/ConvoGlyph';
import { allChats, convoInfo, convoPath, liveRooms } from '../layout/convo';
import { ActivityLine } from '../profile/ActivityBits';
import { personProps } from '../profile/personMenu';
import { SharedPictures, openChatBoard } from './ChatBoard';

/**
 * An open chat is laid out like home: words on the left, people in the sky on the right. This is
 * both halves' people part. A short chat starts with who it is where home has the moon and the
 * greeting (ChatHero); the right side (ChatSky) has the friend, the group or the space's live rooms
 * on an orbit, right on the sky, with no panel around them.
 */

/** The people of a group or a space, whoever is around first. */
function peopleOf(s: State, channel: Channel) {
  const ids = channel.guildId ? Object.keys(s.members[channel.guildId] ?? {}) : (channel.recipientIds ?? []);
  return ids
    .filter((u) => u !== s.me?.id)
    .map((u) => ({ id: u, on: (s.presences[u] ?? 'offline') !== 'offline' }))
    .sort((a, b) => Number(b.on) - Number(a.on));
}

/** The chat whose hero is on screen, so the top row can leave the name to it. */
const useSeen = create<{ id: string | null }>(() => ({ id: null }));
export const useHeroSeen = (id: string) => useSeen((s) => s.id === id);

/** The top of a short chat: who or what it is, where home has tonight's moon and the greeting. */
export function ChatHero({ channel }: { channel: Channel }) {
  const box = useRef<HTMLDivElement>(null);
  const id = channel.id;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => useSeen.setState({ id: e.intersectionRatio > 0.7 ? id : null }), { root: el.closest('.msg-scroll'), threshold: [0, 0.7, 1] });
    io.observe(el);
    return () => {
      io.disconnect();
      if (useSeen.getState().id === id) useSeen.setState({ id: null });
    };
  }, [id]);
  return (
    <div ref={box} className="chat-hero view-in">
      {channel.type === 'dm' ? <PersonHero channel={channel} /> : <PlaceHero channel={channel} />}
    </div>
  );
}

function PersonHero({ channel }: { channel: Channel }) {
  const other = useStore((s) => (channel.recipientIds ?? []).find((id) => id !== s.me?.id) ?? null);
  const user = useStore((s) => (other ? s.users[other] : null));
  const shared = useStore((s) => Object.values(s.guilds).filter((g) => other && s.members[g.id]?.[other]).map((g) => g.name), jsonEq);
  if (!user || !other) return null;
  const both = shared.length === 1 ? `You’re both in ${shared[0]}. ` : shared.length ? `You share ${shared.length} spaces. ` : '';
  return (
    <>
      {/* on wide windows the friend is in the sky on the right already */}
      <span {...personProps(other, null)} className="chat-hero-face is-person">
        <Avatar user={user} size={104} animate />
      </span>
      <div className="min-w-0">
        <h2 className="chat-hero-name">{user.displayName || user.username}</h2>
        <p className="chat-hero-line">{user.customStatus || user.bio || `${both}On TheMoon since ${formatDate(user.createdAt)}.`}</p>
      </div>
    </>
  );
}

function PlaceHero({ channel }: { channel: Channel }) {
  const guild = useStore((s) => (channel.guildId ? s.guilds[channel.guildId] : null));
  const name = useStore((s) => (channel.guildId ? channel.name : dmName(s, channel)));
  const count = useStore((s) => peopleOf(s, channel).length + 1);
  return (
    <>
      <span className="chat-hero-face">{guild ? <GuildIcon guild={guild} size={104} /> : <GroupIcon size={104} />}</span>
      <div className="min-w-0">
        <h2 className="chat-hero-name">{name}</h2>
        <p className="chat-hero-line">{channel.topic || `${guild ? `A topic in ${guild.name}` : 'A group chat'} with ${count} people.`}</p>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ the right side

/** Beside an open chat on wide windows: its people in the sky, then anything new waiting elsewhere. */
export function ChatSky({ channel }: { channel: Channel }) {
  const [field, size] = useSize<HTMLElement>();
  return (
    <aside ref={field} className="chat-sky" aria-label="Who’s here">
      <div className="sky-main">
      {size.w ? (
        channel.type === 'dm' ? (
          <FriendSky channel={channel} w={size.w} h={size.h} />
        ) : channel.guildId ? (
          <SpaceSky channel={channel} guildId={channel.guildId} w={size.w} />
        ) : (
          <GroupSky channel={channel} w={size.w} />
        )
      ) : null}
      </div>
      <SkyFoot channel={channel} />
    </aside>
  );
}

/** Under the people, level with the message box: what's new elsewhere, or else the chat's newest pictures. */
function SkyFoot({ channel }: { channel: Channel }) {
  const waiting = useStore((s) => allChats(s).waiting.filter((id) => id !== channel.id && (!channel.guildId || s.channels[id]?.guildId !== channel.guildId)).slice(0, 4), jsonEq);
  return <div className="sky-foot">{waiting.length ? <Waiting ids={waiting} /> : <SharedPictures channelId={channel.id} />}</div>;
}

/** How far out the orbit goes in this much width. */
const orbitFor = (w: number) => Math.max(130, Math.min(340, w * 0.38));

/** The friend in the middle, you as the small moon going round. */
function FriendSky({ channel, w, h }: { channel: Channel; w: number; h: number }) {
  const other = useStore((s) => (channel.recipientIds ?? []).find((id) => id !== s.me?.id) ?? null);
  const me = useStore((s) => s.me?.id ?? null);
  const user = useStore((s) => (other ? s.users[other] : null));
  const presence = useStore((s) => (other ? (s.presences[other] ?? 'offline') : 'offline'));
  const activity = useStore((s) => (other ? (s.activities[other] ?? null) : null));
  if (!user || !other) return null;
  const rx = orbitFor(w);
  const ry = rx * 0.36;
  const face = Math.round(Math.min(rx * 0.72, h * 0.24));
  const small = Math.round(face * 0.34);
  const at = (28 * Math.PI) / 180;
  return (
    <section className="sky-block is-friend" style={{ height: Math.max(face, ry * 2 + small) }} aria-label={user.displayName || user.username}>
      <div className="halo-room" style={{ left: '50%', top: '50%' }}>
        <span className="halo-light" style={{ width: rx * 2.6, height: rx * 2 }} aria-hidden />
        <Orbit rx={rx} />
        <span className="halo-face is-friend" style={{ left: 0, top: 0 }} {...personProps(other, null)}>
          <span className="halo-ring">
            <Avatar user={user} size={face} animate />
          </span>
        </span>
        <span className="halo-face" style={{ left: Math.cos(at) * rx, top: Math.sin(at) * ry }}>
          <span className="halo-ring">{me ? <Avatar userId={me} size={small} /> : null}</span>
        </span>
      </div>
      <div className="sky-words">
        <h2 className={cn('sky-title', presence !== 'offline' && 'is-on')}>{presence === 'offline' ? 'Offline right now' : `${statusLabel(presence)} now`}</h2>
        {activity ? <ActivityLine a={activity} className="text-[15px]" /> : null}
        <div className="sky-buttons">
          <SkyButton icon={<Phone size={17} />} onClick={() => void joinVoice(channel.id)}>
            Call
          </SkyButton>
          <SkyButton icon={<Video size={18} />} onClick={() => void joinVoice(channel.id, { video: true })}>
            Video
          </SkyButton>
        </div>
      </div>
    </section>
  );
}

function GroupSky({ channel, w }: { channel: Channel; w: number }) {
  return (
    <PeopleSky channel={channel} w={w}>
      <SkyButton icon={<Headphones size={17} />} onClick={() => void joinVoice(channel.id)}>
        Call everyone
      </SkyButton>
      <SkyButton icon={<UserPlus size={17} />} onClick={() => openModal({ type: 'newDm', addToChannelId: channel.id })}>
        Add friends
      </SkyButton>
    </PeopleSky>
  );
}

/** One thing at a time: the space's busiest live room if there is one, else its people. */
function SpaceSky({ channel, guildId, w }: { channel: Channel; guildId: string; w: number }) {
  const navigate = useNavigate();
  const room = useStore((s) => liveRooms(s).find((r) => r.guildId === guildId) ?? null, jsonEq);
  const others = useStore((s) => peopleOf(s, channel).filter((p) => p.on && !room?.people.includes(p.id)).map((p) => p.id), jsonEq);
  const first = useAllRooms(12).find((r) => r.guildId === guildId);
  const invite = useStore((s) => can(guildPerms(s, guildId), Permissions.CREATE_INVITE));
  const go = (id: string) => {
    navigate(`/channels/${guildId}/${id}`);
    void joinVoice(id);
  };
  if (room) {
    const rx = orbitFor(w);
    const face = Math.round(rx * (room.people.length <= 3 ? 0.36 : 0.28));
    return (
      <div className="sky-block" style={{ height: rx * 0.72 + face + 150 }}>
        <HaloRoom
          p={{ room, key: false, x: w / 2, y: rx * 0.36 + face / 2, rx, face, title: rx / 78 }}
          mine={false}
          under={
            <>
              <SkyButton icon={<Mic size={17} />} onClick={() => go(room.id)}>
                Join {room.name}
              </SkyButton>
              {others.length ? (
                <button type="button" className="sky-people press" onClick={() => openSheet({ type: 'people', guildId, channelId: channel.id })}>
                  <span className="flex -space-x-2" aria-hidden>
                    {others.slice(0, 4).map((id) => (
                      <Avatar key={id} userId={id} size={30} className="ring-2 ring-night-1" />
                    ))}
                  </span>
                  {others.length} more around
                  <ChevronRight size={17} aria-hidden />
                </button>
              ) : null}
            </>
          }
        />
      </div>
    );
  }
  return (
    <PeopleSky channel={channel} w={w}>
      {first ? (
        <SkyButton icon={<Mic size={17} />} onClick={() => go(first.id)}>
          Start {first.name}
        </SkyButton>
      ) : null}
      {invite ? (
        <SkyButton icon={<UserPlus size={17} />} onClick={() => openModal({ type: 'invite', guildId })}>
          Invite friends
        </SkyButton>
      ) : null}
    </PeopleSky>
  );
}

const MOST = 5; // faces on the orbit; more than this and the last one is "+N"

/** Everyone in the group or space on one orbit, whoever is around in front. */
function PeopleSky({ channel, w, children }: { channel: Channel; w: number; children: React.ReactNode }) {
  const people = useStore((s) => peopleOf(s, channel), jsonEq);
  const rx = orbitFor(w);
  const ry = rx * 0.36;
  const on = people.filter((p) => p.on).length;
  const list = people.slice(0, people.length > MOST ? MOST - 1 : MOST);
  const more = people.length - list.length;
  const at = angles(list.length + (more ? 1 : 0));
  const face = Math.round(list.length <= 3 ? rx * 0.36 : rx * 0.27);
  const spot = (i: number) => {
    const a = (at[i] * Math.PI) / 180;
    return { left: Math.cos(a) * rx, top: Math.sin(a) * ry };
  };
  const seeAll = () => openSheet({ type: 'people', guildId: channel.guildId ?? null, channelId: channel.id });
  return (
    <section className="sky-block" style={{ height: ry * 2 + face }} aria-label="People">
      <div className="halo-room" style={{ left: '50%', top: ry + face / 2 }}>
        <span className="halo-light" style={{ width: rx * 2.5, height: rx * 1.6 }} aria-hidden />
        <Orbit rx={rx} dotted />
        {list.map((p, i) => (
          <PersonOnOrbit key={p.id} id={p.id} on={p.on} guildId={channel.guildId ?? null} size={face} style={spot(i)} />
        ))}
        {more ? (
          <button type="button" className="halo-face press" style={spot(list.length)} onClick={seeAll} aria-label={`See all ${people.length + 1} people`}>
            <span className="halo-more-face" style={{ width: face, height: face }}>
              +{more}
            </span>
          </button>
        ) : null}
        <button type="button" className="halo-center" onClick={seeAll}>
          <b className="font-display" style={{ fontSize: rx * 0.19 }}>
            {on ? `${on} around now` : 'Everyone’s offline'}
          </b>
        </button>
      </div>
      <div className="sky-words is-people">
        <div className="sky-buttons">{children}</div>
      </div>
    </section>
  );
}

function PersonOnOrbit({ id, on, guildId, size, style }: { id: string; on: boolean; guildId: string | null; size: number; style: React.CSSProperties }) {
  const name = useStore((s) => displayName(s, id, guildId));
  return (
    <span className={cn('halo-face', !on && 'is-asleep')} style={style} {...personProps(id, guildId)}>
      <span className="halo-ring">
        <Avatar userId={id} size={size} status={on} cutout="var(--color-night-1)" />
      </span>
      <span className="halo-tag">{name}</span>
    </span>
  );
}

function SkyButton({ icon, onClick, children }: { icon: React.ReactNode; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="cover-button press">
      {icon}
      {children}
    </button>
  );
}

/** Other chats with something new for you, by face. */
function Waiting({ ids }: { ids: string[] }) {
  return (
    <section aria-labelledby="sky-waiting">
      <h2 id="sky-waiting" className="sky-small">
        New in other chats
      </h2>
      <ul className="sky-waiting">
        {ids.map((id) => (
          <WaitingChat key={id} id={id} />
        ))}
      </ul>
    </section>
  );
}

function WaitingChat({ id }: { id: string }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  if (!info) return null;
  return (
    <li>
      <button type="button" className="sky-chat press" onClick={() => navigate(convoPath(info))} onContextMenu={(e) => openChatBoard(e, id)} aria-label={`${info.name}, new messages`} title={info.guild ? `${info.name} in ${info.guild.name}` : info.name}>
        <span className="relative flex">
          <ConvoGlyph info={info} size={48} plain spaceBadge cutout="var(--color-night-1)" />
          {info.mentions ? <CountBadge count={info.mentions} className="absolute -top-1.5 -right-1.5" /> : null}
        </span>
        <span className="flex flex-col items-center max-w-full">
          <span className="truncate max-w-full">{info.name}</span>
          {info.guild ? <small className="truncate max-w-full">{info.guild.name}</small> : null}
        </span>
      </button>
    </li>
  );
}
