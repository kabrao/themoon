import { useEffect, useMemo } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router';
import { Search, WifiOff } from 'lucide-react';
import { loggedOut } from '../../lib/session';
import { connectSocket, setNavigate, startIdleWatch } from '../../lib/socket';
import { useStore } from '../../lib/store';
import { openSwitcher, setMobileNav, useUI } from '../../lib/ui';
import { cn } from '../../lib/format';
import { MoonMark } from '../Avatar';
import { ContextMenuHost, Spinner } from '../ui';
import { ChannelView } from '../chat/ChannelView';
import { FriendsView } from '../home/FriendsView';
import { ModalHost } from '../modals/ModalHost';
import { ProfilePopoutHost } from '../profile/ProfilePopout';
import { IncomingCallHost } from '../voice/IncomingCall';
import { Toasts } from './Toasts';
import { GuildRail } from './GuildRail';
import { GuildSidebar } from './GuildSidebar';
import { DmSidebar } from './DmSidebar';
import { UpdateBanner } from './UpdateBanner';
import { UserPanel } from './UserPanel';
import { VoicePanel } from './VoicePanel';
import { QuickSwitcherHost } from './QuickSwitcher';

export function AppShell() {
  const navigate = useNavigate();
  const ready = useStore((s) => s.ready);

  useEffect(() => {
    setNavigate((p) => navigate(p));
    connectSocket(() => loggedOut());
    startIdleWatch();
  }, [navigate]);

  if (!ready) {
    return (
      <div className="sky h-full flex flex-col items-center justify-center gap-6">
        <span className="drift">
          <MoonMark size={72} glow />
        </span>
        <div className="fade-in flex items-center gap-3 text-dust">
          <Spinner size={18} /> Connecting
        </div>
      </div>
    );
  }

  return (
    <>
      <Routes>
        <Route path="@me" element={<Layout />} />
        <Route path="@me/:channelId" element={<Layout />} />
        <Route path=":guildId" element={<Layout />} />
        <Route path=":guildId/:channelId" element={<Layout />} />
        <Route path="*" element={<Navigate to="/channels/@me" replace />} />
      </Routes>
      <ModalHost />
      <ProfilePopoutHost />
      <IncomingCallHost />
      <ContextMenuHost />
      <QuickSwitcherHost />
      <Toasts />
    </>
  );
}

export function lastChannelKey(guildId: string) {
  return `themoon:last:${guildId}`;
}

function Layout() {
  const params = useParams();
  const guildId = params.guildId && params.guildId !== '@me' ? params.guildId : null;
  const channelId = params.channelId ?? null;
  const guild = useStore((s) => (guildId ? s.guilds[guildId] : null));
  const channel = useStore((s) => (channelId ? s.channels[channelId] : null));
  const connected = useStore((s) => s.connected);
  const mobileNav = useUI((s) => s.mobileNav);
  const firstChannel = useStore((s) => {
    if (!guildId) return null;
    const list = Object.values(s.channels).filter((c) => c.guildId === guildId && c.type === 'text');
    const remembered = localStorage.getItem(lastChannelKey(guildId));
    if (remembered && s.channels[remembered]?.guildId === guildId) return remembered;
    list.sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));
    return list[0]?.id ?? null;
  });

  useEffect(() => {
    if (guildId && channelId && channel) localStorage.setItem(lastChannelKey(guildId), channelId);
    setMobileNav(false);
  }, [guildId, channelId, channel]);

  const main = useMemo(() => {
    if (guildId && !guild) return <Navigate to="/channels/@me" replace />;
    if (guildId && !channelId) {
      return firstChannel ? <Navigate to={`/channels/${guildId}/${firstChannel}`} replace /> : <EmptyGuild />;
    }
    if (channelId && !channel) return <Navigate to={guildId ? `/channels/${guildId}` : '/channels/@me'} replace />;
    if (channel) return <ChannelView key={channel.id} channel={channel} />;
    return <FriendsView />;
  }, [guildId, guild, channelId, channel, firstChannel]);

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <div className="sky h-full flex md:gap-2 md:p-2 overflow-hidden">
      {/* Navigation: one floating sidebar. On phones it slides in as a drawer. */}
      <aside
        aria-label="Navigation"
        className={cn(
          'panel w-[292px] h-full shrink-0 flex flex-col overflow-hidden md:rounded-2xl z-40',
          'max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:w-[min(88vw,320px)] max-md:rounded-r-2xl',
          'max-md:transition-transform max-md:duration-300 max-md:ease-[var(--ease-glide)]',
          mobileNav ? 'max-md:translate-x-0' : 'max-md:-translate-x-[105%]',
        )}
      >
        <GuildRail activeGuildId={guildId} />
        <div className="px-3 pt-2 pb-1 shrink-0">
          <button
            onClick={() => openSwitcher()}
            className="press w-full h-9 px-3 rounded-xl bg-night-0/70 border border-white/[0.05] text-shade text-sm flex items-center gap-2 hover:text-dust hover:border-white/10"
          >
            <Search size={15} />
            <span className="flex-1 text-left">Jump to…</span>
            <kbd className="max-md:hidden text-[10.5px] border border-white/10 rounded px-1 font-sans">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
        </div>
        <div key={guildId ?? '@me'} className="fade-in flex-1 min-h-0 flex flex-col">
          {guildId ? <GuildSidebar guildId={guildId} channelId={channelId} /> : <DmSidebar channelId={channelId} />}
        </div>
        <VoicePanel />
        <UserPanel />
      </aside>
      <div
        className={cn('md:hidden fixed inset-0 z-30 bg-black/55 transition-opacity duration-300', mobileNav ? 'opacity-100' : 'opacity-0 pointer-events-none')}
        onClick={() => setMobileNav(false)}
        aria-hidden
      />
      <main className="panel flex-1 min-w-0 h-full flex flex-col !bg-night-2 relative md:rounded-2xl overflow-hidden max-md:border-0">
        {!connected ? (
          <div className="slide-up shrink-0 flex items-center justify-center gap-2 bg-amber/15 text-amber text-sm py-1.5">
            <WifiOff size={15} /> Reconnecting to the server…
          </div>
        ) : null}
        <UpdateBanner />
        <div key={channelId ?? guildId ?? '@me'} className="view-in flex-1 min-h-0 flex flex-col">
          {main}
        </div>
      </main>
    </div>
  );
}

function EmptyGuild() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
      <span className="drift">
        <MoonMark size={64} />
      </span>
      <h2 className="mt-5 text-lg font-semibold">No text channels yet</h2>
      <p className="text-dust mt-1 max-w-sm">Create one from the server menu at the top left.</p>
    </div>
  );
}
