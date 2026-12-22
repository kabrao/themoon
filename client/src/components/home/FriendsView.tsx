import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Check, MessageCircle, MoreHorizontal, Search, UserMinus, UserPlus, X } from 'lucide-react';
import { del, errorMessage, post, put } from '../../lib/api';
import { cn } from '../../lib/format';
import { useGlide } from '../../lib/glide';
import { displayName, jsonEq, useStore } from '../../lib/store';
import type { RelationshipType } from '../../lib/types';
import { confirmDialog, openSheet, toastError } from '../../lib/ui';
import { Avatar, statusLabel } from '../Avatar';
import { useFadeEdges } from '../layout/bits';
import { MoonMark } from '../Avatar';
import { liveRooms, type LiveRoom } from '../layout/convo';
import { joinVoice, useVoice } from '../../voice/voice';
import { roomPath } from './rooms';
import { ActivityLine } from '../profile/ActivityBits';
import { openDm } from '../profile/ProfilePopout';
import { Button, IconButton, Input, openContextMenu, type MenuItem } from '../ui';

type Tab = 'friends' | 'pending' | 'add';

export function FriendsView({ onClose }: { onClose?: () => void }) {
  const navigate = useNavigate();
  const [picked, setTab] = useState<Tab>('friends');
  const [q, setQ] = useState('');
  const rows = useStore(
    (s) =>
      Object.values(s.relationships)
        .map((r) => ({
          id: r.userId,
          type: r.type as RelationshipType,
          name: displayName(s, r.userId, null),
          username: s.users[r.userId]?.username ?? '',
          status: s.presences[r.userId] ?? 'offline',
          custom: s.users[r.userId]?.customStatus ?? '',
          activity: s.activities[r.userId] ?? null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    jsonEq,
  );
  const match = (r: (typeof rows)[number]) => !q || r.name.toLowerCase().includes(q.toLowerCase()) || r.username.includes(q.toLowerCase());
  const incoming = rows.filter((r) => r.type === 'incoming').length;
  const requests = rows.filter((r) => r.type !== 'friend');
  // when the last request is answered, there is nothing left on that page
  const tab: Tab = picked === 'pending' && !requests.length ? 'friends' : picked;
  // everyone in one list, whoever is here first
  const friends = rows.filter((r) => r.type === 'friend');
  // who is in a room together comes first: that's the thing to join
  const rooms = useStore((s) => liveRooms(s).filter((r) => r.guildId), jsonEq);
  const inRoom = useVoice((s) => (s.status !== 'idle' ? s.channelId : null));
  const talking = new Set(rooms.flatMap((r) => r.people));
  const join = (r: LiveRoom) => {
    openSheet(null);
    navigate(roomPath(r));
    void joinVoice(r.id);
  };
  const groups: { label: string; room?: LiveRoom; people: typeof rows }[] = (
    tab === 'pending'
      ? [{ label: 'Requests', people: requests.filter(match) }]
      : [
          ...rooms.map((room) => ({ label: `In ${room.name}`, room, people: friends.filter((r) => room.people.includes(r.id) && match(r)) })),
          { label: talking.size ? 'Around' : 'Online', people: friends.filter((r) => r.status !== 'offline' && !talking.has(r.id) && match(r)) },
          { label: 'Offline', people: friends.filter((r) => r.status === 'offline' && !talking.has(r.id) && match(r)) },
        ]
  ).filter((g) => g.people.length);

  const tabRow = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useFadeEdges(scroller, 'y', tab === 'add');
  const glide = useGlide(tabRow, tab);
  const tabs: { key: Tab; label: string }[] = [
    { key: 'friends', label: 'Friends' },
    { key: 'pending', label: 'Requests' },
  ];

  return (
    <div className="@container flex-1 flex flex-col min-h-0">
      {/* in a narrow panel or on a phone the tabs get their own row under the title, so nothing runs off and × stays next to the title */}
      <header className="shrink-0 flex flex-wrap items-center gap-3 px-4 sm:px-5 pt-4 pb-3">
        <h2 className="font-display text-[20px] font-semibold shrink-0">Friends</h2>
        {/* an action, so it sits by the title and not among the filters; press again to go back to the list */}
        <button
          onClick={() => setTab(tab === 'add' ? 'friends' : 'add')}
          aria-pressed={tab === 'add'}
          className={cn('ghost-pill press shrink-0 !h-8 !px-3', tab === 'add' && '!bg-white/[0.09]')}
        >
          <UserPlus size={15} aria-hidden />
          Add friend
        </button>
        {/* requests only take room when there are some */}
        {requests.length ? (
          <nav ref={tabRow} className="relative flex items-center gap-1 shrink-0 p-1 rounded-control bg-night-0/50 border border-white/[0.04] @max-xl:order-last @max-xl:w-full">
            {glide ? <span style={glide} className="rounded-chip bg-white/[0.09]" aria-hidden /> : null}
            {tabs.map((t) => (
              <button
                key={t.key}
                data-glide={t.key}
                onClick={() => setTab(t.key)}
                className={cn('press relative h-8 px-3 rounded-chip text-sm flex items-center justify-center gap-1.5 whitespace-nowrap @max-xl:grow', tab === t.key ? 'text-regolith' : 'text-dust hover:text-regolith')}
              >
                {t.label}
                {t.key === 'pending' && incoming ? <span className="min-w-5 h-5 px-1.5 rounded-full bg-rose text-snow text-[11px] font-semibold flex items-center justify-center">{incoming}</span> : null}
              </button>
            ))}
          </nav>
        ) : null}
        {onClose ? (
          <button onClick={onClose} aria-label="Close" className="press ml-auto shrink-0 w-9 h-9 rounded-control text-dust hover:text-regolith hover:bg-white/[0.07] flex items-center justify-center">
            <X size={18} />
          </button>
        ) : null}
      </header>

      {tab === 'add' ? (
        <AddFriend />
      ) : (
        <div ref={scroller} className="flex-1 min-h-0 overflow-y-auto scroll-thin px-4 sm:px-6 py-5">
          {/* one column: the search box, the label and the rows' faces and buttons share a left and right edge
              (the "more" button sits before Message, so Message always ends on the search box's right edge) */}
          <div className="max-w-3xl">
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-shade" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="pl-9 bg-night-0" />
            </div>
            {groups.map((g) => (
              <section key={g.room?.id ?? g.label} className="mt-6">
                <div className="flex items-center gap-3 min-h-9 mb-1">
                  <h2 className={cn('min-w-0 truncate', g.room ? 'font-display text-[22px] !leading-[1.3]' : 'text-[15px] font-medium text-shade')}>
                    {g.label} {g.room ? null : <span className="tabular-nums">{g.people.length}</span>}
                  </h2>
                  {g.room && g.room.id !== inRoom ? (
                    <button type="button" onClick={() => join(g.room!)} aria-label={`Join ${g.room.name}`} className="band-join press ml-auto shrink-0 h-8 px-4 rounded-full text-[15px] font-medium">
                      Join
                    </button>
                  ) : null}
                </div>
                <div className="flex flex-col stagger -mx-2.5">
                  {g.people.map((r) => {
                    const open = () => void openDm(r.id, (p) => { openSheet(null); navigate(p); });
                    const more: MenuItem[] = [
                      { label: 'Message', icon: <MessageCircle size={16} />, onClick: open },
                      { separator: true },
                      {
                        label: 'Remove friend',
                        icon: <UserMinus size={16} />,
                        danger: true,
                        onClick: () =>
                          confirmDialog({
                            title: `Remove ${r.name}?`,
                            body: 'You can still message each other if you share a space.',
                            confirmLabel: 'Remove friend',
                            danger: true,
                            onConfirm: () => del(`/users/@me/relationships/${r.id}`),
                          }),
                      },
                    ];
                    return (
                      <div
                        key={r.id}
                        className={cn('group flex items-center gap-3 h-[60px] px-2.5 rounded-control hover:bg-white/[0.05] transition-colors duration-150', r.type === 'friend' && 'cursor-pointer')}
                        onClick={() => r.type === 'friend' && open()}
                        onContextMenu={(e) => r.type === 'friend' && openContextMenu(e, more)}
                      >
                        <Avatar userId={r.id} size={44} status={r.status} cutout="var(--color-night-1)" />
                        {/* one second line, the same as People: what they're up to or their status, else nothing */}
                        <div className="flex-1 min-w-0">
                          <div className="text-[16px] font-medium truncate">{r.name}</div>
                          {r.type === 'friend' && r.activity ? (
                            <ActivityLine a={r.activity} className="text-[14.5px] leading-5" />
                          ) : r.type !== 'friend' || r.custom || (r.status !== 'online' && r.status !== 'offline') ? (
                            <div className="text-[14.5px] leading-5 truncate text-shade">
                              {r.type === 'incoming' ? 'Wants to be your friend' : r.type === 'outgoing' ? 'Friend request sent' : r.custom || statusLabel(r.status)}
                            </div>
                          ) : null}
                        </div>
                        <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                          {r.type === 'friend' ? (
                            <>
                              <IconButton
                                label="More"
                                className="w-9 h-9 rounded-full [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-150"
                                onClick={(e) => {
                                  const b = e.currentTarget.getBoundingClientRect();
                                  openContextMenu({ clientX: b.left, clientY: b.bottom + 4, preventDefault: () => {} }, more);
                                }}
                              >
                                <MoreHorizontal size={18} />
                              </IconButton>
                              <IconButton label={`Message ${r.name}`} className="w-9 h-9 rounded-full" onClick={open}>
                                <MessageCircle size={19} />
                              </IconButton>
                            </>
                          ) : r.type === 'incoming' ? (
                            <>
                              <IconButton label="Accept" className="bg-night-3 w-9 h-9 rounded-full hover:!text-mint" onClick={() => put(`/users/@me/relationships/${r.id}`).catch(toastError)}>
                                <Check size={18} />
                              </IconButton>
                              <IconButton label="Ignore" className="bg-night-3 w-9 h-9 rounded-full hover:!text-rose" onClick={() => del(`/users/@me/relationships/${r.id}`).catch(toastError)}>
                                <X size={18} />
                              </IconButton>
                            </>
                          ) : (
                            <IconButton label="Cancel request" className="bg-night-3 w-9 h-9 rounded-full hover:!text-rose" onClick={() => del(`/users/@me/relationships/${r.id}`).catch(toastError)}>
                              <X size={18} />
                            </IconButton>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
          {groups.length === 0 ? (
            <div className="flex flex-col items-center text-center pt-16">
              <span>
                <MoonMark size={72} glow />
              </span>
              <p className="font-display text-[26px] leading-tight mt-5">
                {q ? 'Nobody by that name' : 'No friends yet'}
              </p>
              <p className="text-dust mt-2 max-w-xs">{q ? 'Try another name, or add them as a friend above.' : 'Add someone by their username, with the button above.'}</p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function AddFriend() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setResult(null);
    try {
      await post('/users/@me/relationships', { username: name.trim().replace(/^@/, '') });
      setResult({ ok: true, text: `Friend request sent to ${name.trim()}.` });
      setName('');
    } catch (err) {
      setResult({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="px-6 py-6">
      <p className="text-sm text-dust">Type their username (not their display name).</p>
      <form onSubmit={submit} className={cn('mt-4 max-w-2xl flex items-center gap-2 p-1.5 pl-3 rounded-control bg-night-0 border', result ? (result.ok ? 'border-mint' : 'border-rose') : 'border-night-4 focus-within:border-moon/60')}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value.toLowerCase())}
          placeholder="e.g. salma"
          className="flex-1 min-w-0 bg-transparent outline-none h-9"
          autoFocus
          autoCapitalize="none"
          spellCheck={false}
          aria-label="Username"
        />
        <Button type="submit" loading={busy} disabled={!name.trim()} className="shrink-0">
          <span className="max-sm:hidden">Send friend request</span>
          <span className="sm:hidden">Send request</span>
        </Button>
      </form>
      {result ? <p className={cn('text-sm mt-2', result.ok ? 'text-mint' : 'text-rose')}>{result.text}</p> : null}
    </div>
  );
}
