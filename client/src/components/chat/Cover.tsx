import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Headphones, Phone, UserPlus } from 'lucide-react';
import { formatDate } from '../../lib/format';
import { can, guildPerms } from '../../lib/perms';
import { dmName, jsonEq, useStore, type State } from '../../lib/store';
import { Permissions, type Channel } from '../../lib/types';
import { openModal, openSheet } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar, GuildIcon, statusLabel } from '../Avatar';
import { GroupIcon } from '../layout/bits';
import { ActivityLine } from '../profile/ActivityBits';
import { personProps } from '../profile/personMenu';
import { MessageContent } from './MessageContent';

/** A chat this short leaves most of the window empty, so its cover fills the rest. */
const SHORT = 12;

/**
 * Whether a chat opens with its cover: everything in it is loaded and there are only a few
 * messages. In a call the call has the room, and a room's own chat is a narrow strip.
 */
export function useCover(channel: Channel | null | undefined): boolean {
  const id = channel?.id ?? '';
  const short = useStore((s) => {
    const cm = s.messages[id];
    return !!cm?.loaded && !cm.hasMore && cm.items.length <= SHORT;
  });
  const inCall = useVoice((s) => s.channelId === id && s.status !== 'idle');
  return short && !inCall && !!channel && channel.type !== 'voice';
}

/** The people of a group or a space, whoever is around first. */
function peopleOf(s: State, channel: Channel) {
  const ids = channel.guildId ? Object.keys(s.members[channel.guildId] ?? {}) : (channel.recipientIds ?? []);
  return ids
    .filter((u) => u !== s.me?.id)
    .map((u) => ({ id: u, on: (s.presences[u] ?? 'offline') !== 'offline' }))
    .sort((a, b) => Number(b.on) - Number(a.on));
}

/**
 * How a short chat opens: who or what it is, in the middle of the space the few messages leave
 * free. It steps aside as soon as there isn't room for all of it.
 */
export function Cover({ channel }: { channel: Channel }) {
  const box = useRef<HTMLDivElement>(null);
  const id = channel.id;
  useLayoutEffect(() => {
    const el = box.current;
    const inner = el?.firstElementChild as HTMLElement | null;
    const content = el?.parentElement;
    const scroller = content?.parentElement;
    if (!el || !inner || !content || !scroller) return;
    let tall = 0; // how tall this is when it shows
    const fit = () => {
      if (!el.hidden) {
        const st = getComputedStyle(el);
        tall = inner.offsetHeight + parseFloat(st.paddingTop) + parseFloat(st.paddingBottom);
      }
      const need = Array.from(content.children).reduce((n, c) => {
        if (c === el) return n + tall;
        const st = getComputedStyle(c);
        return n + (c as HTMLElement).offsetHeight + parseFloat(st.marginTop) + parseFloat(st.marginBottom);
      }, 48);
      const hide = scroller.clientHeight < need;
      if (el.hidden !== hide) el.hidden = hide;
    };
    fit();
    const ro = new ResizeObserver(fit);
    const watch = () => {
      for (const c of Array.from(content.children)) ro.observe(c);
    };
    ro.observe(scroller);
    ro.observe(content);
    watch();
    const mo = new MutationObserver(() => {
      watch();
      fit();
    });
    mo.observe(content, { childList: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [id]);
  return (
    <div ref={box} className="chat-cover view-in">
      <div className="cover-in">{channel.type === 'dm' ? <PersonCover channel={channel} /> : <PlaceCover channel={channel} />}</div>
    </div>
  );
}

function CoverButton({ icon, onClick, main, children }: { icon: ReactNode; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; main?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={main ? 'cover-button is-main press' : 'cover-button press'}>
      {icon}
      {children}
    </button>
  );
}

function PersonCover({ channel }: { channel: Channel }) {
  const other = useStore((s) => (channel.recipientIds ?? []).find((id) => id !== s.me?.id) ?? null);
  const user = useStore((s) => (other ? s.users[other] : null));
  const presence = useStore((s) => (other ? (s.presences[other] ?? 'offline') : 'offline'));
  const activity = useStore((s) => (other ? (s.activities[other] ?? null) : null));
  const shared = useStore(
    (s) =>
      Object.values(s.guilds)
        .filter((g) => other && s.members[g.id]?.[other])
        .map((g) => ({ id: g.id, name: g.name, icon: g.icon, iconAnimated: g.iconAnimated })),
    jsonEq,
  );
  if (!user || !other) return null;
  const name = user.displayName || user.username;
  return (
    <>
      <span {...personProps(other, null)} className="cover-face">
        <Avatar user={user} size={window.innerHeight < 900 ? 96 : 136} animate />
      </span>
      <h2 className="cover-name">{name}</h2>
      <p className="cover-line">
        @{user.username}
        <span aria-hidden> · </span>
        <span className={!user.customStatus && presence !== 'offline' ? 'text-mint' : undefined}>{user.customStatus || statusLabel(presence)}</span>
      </p>
      {activity ? <ActivityLine a={activity} className="text-[14px] mt-1" /> : null}
      {user.bio ? (
        <div className="cover-about selectable">
          <MessageContent content={user.bio} guildId={null} className="!text-dust" />
        </div>
      ) : null}
      <p className="cover-facts">
        {shared.length ? (
          <span className="flex items-center gap-2">
            <span className="flex -space-x-1.5">
              {shared.slice(0, 4).map((g) => (
                <GuildIcon key={g.id} guild={g} size={22} className="rounded-full" />
              ))}
            </span>
            {shared.length === 1 ? `You’re both in ${shared[0].name}` : `You share ${shared.length} spaces`}
          </span>
        ) : null}
        <span>On TheMoon since {formatDate(user.createdAt)}</span>
      </p>
      <div className="cover-buttons">
        <CoverButton main icon={<Phone size={17} />} onClick={() => void joinVoice(channel.id)}>
          Call {name}
        </CoverButton>
      </div>
    </>
  );
}

function PlaceCover({ channel }: { channel: Channel }) {
  const guild = useStore((s) => (channel.guildId ? s.guilds[channel.guildId] : null));
  const name = useStore((s) => (channel.guildId ? channel.name : dmName(s, channel)));
  const people = useStore((s) => peopleOf(s, channel), jsonEq);
  const invite = useStore((s) => (channel.guildId ? can(guildPerms(s, channel.guildId), Permissions.CREATE_INVITE) : true));
  const on = people.filter((p) => p.on).length;
  const seeAll = () => openSheet({ type: 'people', guildId: channel.guildId ?? null, channelId: channel.id });
  return (
    <>
      <span className="cover-face">{guild ? <GuildIcon guild={guild} size={88} /> : <GroupIcon size={88} />}</span>
      <h2 className="cover-name">{name}</h2>
      <p className="cover-line">{channel.topic || (guild ? `A topic in ${guild.name}` : 'A group chat')}</p>
      {people.length ? (
        <button type="button" onClick={seeAll} className="cover-people press">
          <span className="flex -space-x-2">
            {people.slice(0, 7).map((p) => (
              <Avatar key={p.id} userId={p.id} size={40} className={p.on ? 'ring-2 ring-night-1' : 'ring-2 ring-night-1 brightness-[0.6]'} />
            ))}
          </span>
          <span>
            {on ? `${on} around now` : `${people.length + 1} people`}
            <span className="text-shade"> · See everyone</span>
          </span>
        </button>
      ) : null}
      <div className="cover-buttons">
        {!channel.guildId ? (
          <CoverButton main icon={<Headphones size={17} />} onClick={() => void joinVoice(channel.id)}>
            Call everyone
          </CoverButton>
        ) : null}
        {invite ? (
          <CoverButton icon={<UserPlus size={17} />} onClick={() => openModal(channel.guildId ? { type: 'invite', guildId: channel.guildId } : { type: 'newDm', addToChannelId: channel.id })}>
            {channel.guildId ? 'Invite friends' : 'Add friends'}
          </CoverButton>
        ) : null}
      </div>
    </>
  );
}
