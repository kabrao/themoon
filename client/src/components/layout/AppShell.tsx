import { useEffect, useMemo } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router';
import { WifiOff } from 'lucide-react';
import { loggedOut } from '../../lib/session';
import { connectSocket, setNavigate, startIdleWatch } from '../../lib/socket';
import { useStore } from '../../lib/store';
import { setMobileNav, useUI } from '../../lib/ui';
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
      <div className="h-full flex flex-col items-center justify-center gap-6 bg-night-0">
        <MoonMark size={72} glow />
        <div className="flex items-center gap-3 text-dust">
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

  return (
    <div className="h-full flex overflow-hidden bg-night-0">
      {/* Navigation: rail + sidebar. On phones it slides in as a drawer. */}
      <div
        className={cn(
          'flex h-full shrink-0 z-40 transition-transform duration-200',
          'max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:shadow-2xl',
          mobileNav ? 'max-md:translate-x-0' : 'max-md:-translate-x-full',
        )}
      >
        <GuildRail activeGuildId={guildId} />
        <div className="w-60 h-full flex flex-col bg-night-1 border-r border-white/[0.03]">
          {guildId ? <GuildSidebar guildId={guildId} channelId={channelId} /> : <DmSidebar channelId={channelId} />}
          <VoicePanel />
          <UserPanel />
        </div>
      </div>
      {mobileNav ? <div className="md:hidden fixed inset-0 z-30 bg-black/50" onClick={() => setMobileNav(false)} /> : null}
      <main className="flex-1 min-w-0 h-full flex flex-col bg-night-2 relative">
        {!connected ? (
          <div className="shrink-0 flex items-center justify-center gap-2 bg-amber/15 text-amber text-sm py-1.5">
            <WifiOff size={15} /> Reconnecting to the server…
          </div>
        ) : null}
        <UpdateBanner />
        {main}
      </main>
    </div>
  );
}

function EmptyGuild() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
      <MoonMark size={64} />
      <h2 className="mt-5 text-lg font-semibold">No text channels yet</h2>
      <p className="text-dust mt-1 max-w-sm">Create one from the server menu at the top left.</p>
    </div>
  );
}
