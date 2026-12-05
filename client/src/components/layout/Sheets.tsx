import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { MessageSquarePlus, Plus, X } from 'lucide-react';
import { cn, plural } from '../../lib/format';
import { dmName, isUnread, jsonEq, useStore } from '../../lib/store';
import { openModal, openSheet, useUI, type SheetSpec } from '../../lib/ui';
import { Avatar, GuildIcon } from '../Avatar';
import { MemberList, RecipientList } from '../chat/MemberList';
import { FriendsView } from '../home/FriendsView';
import { CountBadge, GroupIcon, spaceBadge, spacePath } from './bits';

export function SheetHost() {
  const sheet = useUI((s) => s.sheet);
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]')) openSheet(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);
  if (!sheet) return null;
  return createPortal(<Sheet spec={sheet} />, document.body);
}

function Sheet({ spec }: { spec: SheetSpec }) {
  const close = () => openSheet(null);
  const title = spec.type === 'spaces' ? 'Your spaces' : spec.type === 'chats' ? 'Chats' : spec.type === 'friends' ? 'Friends' : 'People';
  return (
    <>
      <div className="fade-in fixed inset-0 z-30 bg-black/45 backdrop-blur-[2px]" onClick={close} aria-hidden />
      <section
        role="region"
        aria-label={title}
        className={cn(
          'slide-up fixed z-30 left-1/2 -translate-x-1/2 bottom-[calc(61px+env(safe-area-inset-bottom))] w-[min(980px,100vw)]',
          'max-h-[min(72vh,760px)] flex flex-col rounded-t-[22px] bg-night-1 border border-b-0 border-white/[0.07] shadow-[0_-20px_60px_-20px_rgb(0_0_0/0.8)] overflow-hidden',
        )}
      >
        {spec.type !== 'friends' ? (
          <header className="flex items-center gap-3 px-5 pt-4 pb-3 shrink-0">
            <h2 className="text-lg font-semibold tracking-tight flex-1">{title}</h2>
            {spec.type === 'spaces' ? (
              <button onClick={() => openModal({ type: 'createGuild' })} className="press h-9 px-3 rounded-xl bg-moon text-ink text-sm font-medium flex items-center gap-1.5">
                <Plus size={16} /> New or join
              </button>
            ) : spec.type === 'chats' ? (
              <button onClick={() => openModal({ type: 'newDm' })} className="press h-9 px-3 rounded-xl bg-moon text-ink text-sm font-medium flex items-center gap-1.5">
                <MessageSquarePlus size={16} /> New chat
              </button>
            ) : null}
            <button onClick={close} aria-label="Close" className="press w-9 h-9 rounded-xl text-dust hover:text-regolith hover:bg-white/[0.07] flex items-center justify-center">
              <X size={18} />
            </button>
          </header>
        ) : null}
        <div className={cn('flex-1 min-h-0 overflow-y-auto scroll-thin', spec.type === 'friends' ? 'flex flex-col' : 'px-5 pb-5')}>
          {spec.type === 'spaces' ? <SpacesGrid /> : null}
          {spec.type === 'chats' ? <ChatsList /> : null}
          {spec.type === 'friends' ? <FriendsView onClose={close} /> : null}
          {spec.type === 'people' ? <PeopleSheet guildId={spec.guildId} channelId={spec.channelId} /> : null}
        </div>
      </section>
    </>
  );
}

function SpacesGrid() {
  const navigate = useNavigate();
  const ids = useStore((s) => s.guildOrder);
  if (!ids.length) {
    return (
      <div className="text-center py-10">
        <p className="text-dust">You’re not in any spaces yet.</p>
        <button onClick={() => openModal({ type: 'createGuild' })} className="press mt-4 h-10 px-4 rounded-xl bg-moon text-ink font-medium">
          Start a space or join one
        </button>
      </div>
    );
  }
  return (
    <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(200px,1fr))] stagger">
      {ids.map((id) => (
        <SpaceCard
          key={id}
          guildId={id}
          onOpen={() => {
            openSheet(null);
            navigate(spacePath(id));
          }}
        />
      ))}
    </div>
  );
}

export function SpaceCard({ guildId, onOpen }: { guildId: string; onOpen: () => void }) {
  const g = useStore((s) => s.guilds[guildId]);
  const badge = useStore((s) => spaceBadge(s, guildId), jsonEq);
  const online = useStore((s) => Object.keys(s.members[guildId] ?? {}).filter((u) => (s.presences[u] ?? 'offline') !== 'offline').length);
  const total = useStore((s) => Object.keys(s.members[guildId] ?? {}).length);
  const live = useStore((s) => Object.values(s.voice).filter((v) => s.channels[v.channelId]?.guildId === guildId).length);
  if (!g) return null;
  return (
    <button onClick={onOpen} className="lift press relative text-left rounded-3xl card p-4 hover:border-white/15 overflow-hidden group">
      <span className="absolute -right-10 -top-10 w-32 h-32 rounded-full bg-moon/10 blur-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-500" aria-hidden />
      <div className="flex items-start justify-between">
        <GuildIcon guild={g} size={52} className="!rounded-2xl" />
        <div className="flex items-center gap-1.5">
          {badge.unread && !badge.mentions ? <span className="w-2 h-2 rounded-full bg-moon" aria-label="New messages" /> : null}
          <CountBadge count={badge.mentions} />
        </div>
      </div>
      <div className="mt-3 font-semibold truncate">{g.name}</div>
      <div className="text-xs text-shade mt-0.5 flex items-center gap-2">
        <span className="flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-mint" /> {online} online
        </span>
        <span>{plural(total, 'member')}</span>
      </div>
      {live ? (
        <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-mint bg-mint/10 rounded-full px-2 py-0.5">
          <span className="wave flex items-end gap-px h-2.5" aria-hidden>
            <span className="w-0.5 h-full bg-mint rounded-full" />
            <span className="w-0.5 h-full bg-mint rounded-full" />
            <span className="w-0.5 h-full bg-mint rounded-full" />
          </span>
          {live} in a room
        </div>
      ) : null}
    </button>
  );
}

function ChatsList() {
  const dms = useStore(
    (s) =>
      Object.values(s.channels)
        .filter((c) => (c.type === 'dm' || c.type === 'group_dm') && (!c.hidden || (s.readStates[c.id]?.mentionCount ?? 0) > 0))
        .sort((a, b) => {
          const ka = a.lastMessageId ?? a.id;
          const kb = b.lastMessageId ?? b.id;
          return ka.length !== kb.length ? kb.length - ka.length : kb < ka ? -1 : kb > ka ? 1 : 0;
        })
        .map((c) => c.id),
    jsonEq,
  );
  if (!dms.length) {
    return <p className="text-dust text-center py-10">No chats yet. Start one with a friend.</p>;
  }
  return (
    <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(260px,1fr))] stagger">
      {dms.map((id) => (
        <ChatCard key={id} id={id} />
      ))}
    </div>
  );
}

export function ChatCard({ id }: { id: string }) {
  const navigate = useNavigate();
  const info = useStore((s) => {
    const c = s.channels[id];
    if (!c) return null;
    const other = (c.recipientIds ?? []).find((u) => u !== s.me?.id) ?? null;
    return {
      name: dmName(s, c),
      group: c.type === 'group_dm',
      other,
      members: c.recipientIds?.length ?? 0,
      custom: other && c.type === 'dm' ? (s.users[other]?.customStatus ?? '') : '',
      unread: isUnread(s, id),
      mentions: s.readStates[id]?.mentionCount ?? 0,
      call: !!s.calls[id],
    };
  }, jsonEq);
  if (!info) return null;
  return (
    <button
      onClick={() => {
        openSheet(null);
        navigate(`/channels/@me/${id}`);
      }}
      className="lift press flex items-center gap-3 p-3 rounded-2xl card text-left hover:border-white/15"
    >
      {info.group ? <GroupIcon size={44} /> : <Avatar userId={info.other} size={44} status cutout="var(--color-night-1)" />}
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate', info.unread ? 'font-semibold text-regolith' : 'font-medium text-dust')}>{info.name}</span>
        <span className="block text-xs truncate">
          {info.call ? <span className="text-mint">In a call now</span> : info.group ? <span className="text-shade">{plural(info.members, 'person', 'people')}</span> : info.custom ? <span className="text-lilac">{info.custom}</span> : <span className="text-shade">Direct chat</span>}
        </span>
      </span>
      <CountBadge count={info.mentions} />
      {info.unread && !info.mentions ? <span className="w-2 h-2 rounded-full bg-moon shrink-0" /> : null}
    </button>
  );
}

function PeopleSheet({ guildId, channelId }: { guildId: string | null; channelId?: string }) {
  const channel = useStore((s) => (channelId ? s.channels[channelId] : null));
  if (guildId) return <MemberList guildId={guildId} />;
  if (channel) return <RecipientList channel={channel} />;
  return null;
}
