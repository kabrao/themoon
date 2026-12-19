import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Check, MessageCircle, Search, UserMinus, X } from 'lucide-react';
import { del, errorMessage, post, put } from '../../lib/api';
import { cn } from '../../lib/format';
import { useGlide } from '../../lib/glide';
import { displayName, jsonEq, useStore } from '../../lib/store';
import type { RelationshipType } from '../../lib/types';
import { confirmDialog, openSheet, toastError } from '../../lib/ui';
import { Avatar, statusLabel } from '../Avatar';
import { ActivityLine } from '../profile/ActivityBits';
import { MoonMark } from '../Avatar';
import { openDm } from '../profile/ProfilePopout';
import { Button, IconButton, Input } from '../ui';

type Tab = 'online' | 'all' | 'pending' | 'add';

export function FriendsView({ onClose }: { onClose?: () => void }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('online');
  const [q, setQ] = useState('');
  const pendingCount = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);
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
  const list = rows.filter((r) => {
    if (tab === 'online' && (r.type !== 'friend' || r.status === 'offline')) return false;
    if (tab === 'all' && r.type !== 'friend') return false;
    if (tab === 'pending' && r.type === 'friend') return false;
    if (q && !r.name.toLowerCase().includes(q.toLowerCase()) && !r.username.includes(q.toLowerCase())) return false;
    return true;
  });

  const tabRow = useRef<HTMLElement>(null);
  const glide = useGlide(tabRow, tab);
  const tabs: { key: Tab; label: string }[] = [
    { key: 'online', label: 'Online' },
    { key: 'all', label: 'All' },
    { key: 'pending', label: 'Pending' },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <header className="shrink-0 flex items-center gap-3 px-5 pt-4 pb-3 overflow-x-auto scroll-none">
        <h2 className="font-display text-[20px] font-semibold shrink-0">Friends</h2>
        <nav ref={tabRow} className="relative flex items-center gap-1 shrink-0 p-1 rounded-xl bg-night-0/50 border border-white/[0.04]">
          {glide ? <span style={glide} className="rounded-lg bg-white/[0.09]" aria-hidden /> : null}
          {tabs.map((t) => (
            <button
              key={t.key}
              data-glide={t.key}
              onClick={() => setTab(t.key)}
              className={cn('press relative h-8 px-3 rounded-lg text-sm flex items-center gap-1.5', tab === t.key ? 'text-regolith' : 'text-dust hover:text-regolith')}
            >
              {t.label}
              {t.key === 'pending' && pendingCount ? <span className="min-w-5 h-5 px-1.5 rounded-full bg-rose text-snow text-[11px] font-semibold flex items-center justify-center">{pendingCount}</span> : null}
            </button>
          ))}
          <button
            data-glide="add"
            onClick={() => setTab('add')}
            className={cn('press relative h-8 px-3 rounded-lg text-sm font-medium', tab === 'add' ? 'text-mint' : 'text-mint/80 hover:text-mint')}
          >
            Add friend
          </button>
        </nav>
        {onClose ? (
          <button onClick={onClose} aria-label="Close" className="press ml-auto shrink-0 w-9 h-9 rounded-xl text-dust hover:text-regolith hover:bg-white/[0.07] flex items-center justify-center">
            <X size={18} />
          </button>
        ) : null}
      </header>

      {tab === 'add' ? (
        <AddFriend />
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto scroll-thin px-4 sm:px-6 py-5">
          <div className="relative max-w-md">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-shade" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="pl-9 bg-night-0" />
          </div>
          <h2 className="text-[12.5px] font-medium text-shade mt-5 mb-3">
            {tab === 'online' ? 'Online' : tab === 'all' ? 'All friends' : 'Pending'} <span className="tabular-nums">{list.length}</span>
          </h2>
          <div key={tab} className="grid gap-2.5 grid-cols-[repeat(auto-fill,minmax(260px,1fr))] stagger">
            {list.map((r) => (
              <div
                key={r.id}
                className="lift group flex items-center gap-3 p-3 rounded-card card hover:border-white/15 cursor-pointer"
                onClick={() => r.type === 'friend' && void openDm(r.id, (p) => { openSheet(null); navigate(p); })}
              >
                <Avatar userId={r.id} size={44} status={r.status} cutout="var(--color-night-1)" />
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">
                    {r.name}
                  </div>
                  <div className="text-xs text-shade truncate">@{r.username}</div>
                  {r.type === 'friend' && r.activity ? (
                    <ActivityLine a={r.activity} />
                  ) : (
                  <div className={cn('text-xs truncate', r.custom && r.type === 'friend' ? 'text-lilac' : 'text-dust')}>
                    {r.type === 'incoming' ? 'Wants to be your friend' : r.type === 'outgoing' ? 'Friend request sent' : r.custom || statusLabel(r.status)}
                  </div>
                  )}
                </div>
                <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                  {r.type === 'friend' ? (
                    <>
                      <IconButton label="Message" onClick={() => void openDm(r.id, (p) => { openSheet(null); navigate(p); })} className="bg-night-3 w-9 h-9 rounded-full">
                        <MessageCircle size={18} />
                      </IconButton>
                      <IconButton
                        label="Remove friend"
                        className="bg-night-3 w-9 h-9 rounded-full hover:!text-rose"
                        onClick={() =>
                          confirmDialog({
                            title: `Remove ${r.name}?`,
                            body: 'You can still message each other if you share a space.',
                            confirmLabel: 'Remove friend',
                            danger: true,
                            onConfirm: () => del(`/users/@me/relationships/${r.id}`),
                          })
                        }
                      >
                        <UserMinus size={18} />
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
            ))}
          </div>
          {list.length === 0 ? (
            <div className="flex flex-col items-center text-center pt-16">
              <span className="drift">
                <MoonMark size={72} glow />
              </span>
              <p className="text-dust mt-5 max-w-xs">
                {tab === 'online'
                  ? 'No friends are online right now. Quiet night.'
                  : tab === 'pending'
                    ? 'No friend requests right now.'
                    : 'No friends yet. Add someone by their username.'}
              </p>
              {tab !== 'pending' ? (
                <Button className="mt-5" onClick={() => setTab('add')}>
                  Add friend
                </Button>
              ) : null}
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
    <div className="px-6 py-6 border-b border-white/5">
      <h2 className="font-display text-[20px] font-semibold">Add friend</h2>
      <p className="text-sm text-dust mt-1">Type their username (not their display name).</p>
      <form onSubmit={submit} className={cn('mt-4 max-w-2xl flex items-center gap-2 p-1.5 pl-3 rounded-xl bg-night-0 border', result ? (result.ok ? 'border-mint' : 'border-rose') : 'border-night-4 focus-within:border-moon/60')}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value.toLowerCase())}
          placeholder="username"
          className="flex-1 bg-transparent outline-none h-9"
          autoFocus
          autoCapitalize="none"
          spellCheck={false}
          aria-label="Username"
        />
        <Button type="submit" loading={busy} disabled={!name.trim()}>
          Send friend request
        </Button>
      </form>
      {result ? <p className={cn('text-sm mt-2', result.ok ? 'text-mint' : 'text-rose')}>{result.text}</p> : null}
    </div>
  );
}
