import { useEffect, useMemo, useRef } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { WifiOff } from 'lucide-react';
import { startActivitySharing } from '../../lib/activity';
import { loggedOut } from '../../lib/session';
import { connectSocket, setNavigate, startIdleWatch } from '../../lib/socket';
import { sounds } from '../../lib/sounds';
import { useStore } from '../../lib/store';
import { openSheet } from '../../lib/ui';
import { MoonMark } from '../Avatar';
import { ContextMenuHost, Spinner } from '../ui';
import { PersonMenuHost } from '../profile/personMenu';
import { ChatBoardHost, ChatSide, hasSide } from '../chat/ChatBoard';
import { PersonSheetHost } from '../ui/ActionSheet';
import { ChannelView } from '../chat/ChannelView';
import { HomeView } from '../home/HomeView';
import { ModalHost } from '../modals/ModalHost';
import { ProfilePopoutHost } from '../profile/ProfilePopout';
import { IncomingCallHost } from '../voice/IncomingCall';
import { Toasts } from './Toasts';
import { UpdateBanner } from './UpdateBanner';
import { QuickSwitcherHost } from './QuickSwitcher';
import { Horizon } from './Horizon';
import { SheetHost } from './Sheets';
import { SpaceRow } from './SpaceRow';
import { HOME, activeTab, closeTab, cycleTab, goTonight, openNewTab, pruneTabs, setActivePath } from '../../lib/tabs';
import { useUI } from '../../lib/ui';
import { tabTarget } from './TabStrip';
import { lastChannelKey } from './bits';
import { useVoice } from '../../voice/voice';
import { LiveSky } from '../sky/LiveSky';
import { useIsPhone, useIsWide, useRail } from '../../lib/phone';
import { usePrefs } from '../../lib/prefs';
import { ChatsRail } from './ChatsRail';

export { lastChannelKey };

export function AppShell() {
  const navigate = useNavigate();
  const ready = useStore((s) => s.ready);

  useEffect(() => {
    setNavigate((p) => navigate(p));
    connectSocket(() => loggedOut());
    startIdleWatch();
    startActivitySharing();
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
      <TabSync />
      <LiveSky />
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
      <PersonMenuHost />
      <ChatBoardHost />
      <PersonSheetHost />
      <QuickSwitcherHost />
      <SheetHost />
      <Toasts />
    </>
  );
}

function Layout() {
  const params = useParams();
  const guildId = params.guildId && params.guildId !== '@me' ? params.guildId : null;
  const channelId = params.channelId ?? null;
  const guild = useStore((s) => (guildId ? s.guilds[guildId] : null));
  const channel = useStore((s) => (channelId ? s.channels[channelId] : null));
  const connected = useStore((s) => s.connected);
  // phones: the chat's title opens the topics instead of a sideways row
  const phone = useIsPhone();
  const rail = useRail();
  const wide = useIsWide();
  const showSide = usePrefs((p) => (channel?.guildId ? p.showSpacePanel : p.showMembers));
  // a room shows who's around until you're in it (then the stage gets the width) or open its chat
  const roomBusy = useUI((s) => s.voiceChatOpen);
  const inRoom = useVoice((s) => s.channelId === channelId && (s.status === 'connected' || s.status === 'reconnecting'));
  const side = !!channel && wide && showSide && hasSide(channel) && !(channel.type === 'voice' && (roomBusy || inRoom));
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
  }, [guildId, channelId, channel]);
  // tabs for chats that are gone (you left the space, the topic was deleted) close themselves
  const channelCount = useStore((s) => Object.keys(s.channels).length);
  useEffect(() => {
    const s = useStore.getState();
    pruneTabs((id) => !!s.channels[id]);
  }, [channelCount]);
  // going somewhere closes any open panel, with a tiny tick so moving around has a feel
  const first = useRef(true);
  useEffect(() => {
    openSheet(null);
    if (first.current) first.current = false;
    else sounds.nav();
  }, [guildId, channelId]);

  const main = useMemo(() => {
    if (guildId && !guild) return <Navigate to="/channels/@me" replace />;
    if (guildId && !channelId) {
      return firstChannel ? <Navigate to={`/channels/${guildId}/${firstChannel}`} replace /> : <EmptyGuild />;
    }
    if (channelId && !channel) return <Navigate to={guildId ? `/channels/${guildId}` : '/channels/@me'} replace />;
    if (channel) return <ChannelView key={channel.id} channel={channel} />;
    return <HomeView />;
  }, [guildId, guild, channelId, channel, firstChannel]);

  // Home is the whole night sky. Anywhere else, the sky folds into the horizon band above the chat.
  const home = !channelId && !guildId;
  return (
    <div className="app-frame h-full flex flex-col overflow-hidden bg-night-0 relative z-[1]">
      {!connected ? (
        <div className="slide-up shrink-0 flex items-center justify-center gap-2 bg-amber/15 text-amber text-sm py-1.5">
          <WifiOff size={15} /> Reconnecting to the server…
        </div>
      ) : null}
      <UpdateBanner />
      {home ? (
        <main className="flex-1 min-h-0 flex flex-col overflow-x-hidden overflow-y-auto scroll-thin relative isolate">
          <div key="@home" className="tune-in flex-1 min-h-0 flex flex-col">
            {main}
          </div>
        </main>
      ) : (
        <>
          <Horizon />
          {/* wide windows: your chats, the open one, and what it's about, side by side */}
          <div className="sky chat-stage flex-1 min-h-0 flex relative isolate">
            {rail ? <ChatsRail activeId={channelId} /> : null}
            <main className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden relative">
              {guildId && channel && !phone ? <SpaceRow guildId={guildId} activeId={channelId} /> : null}
              <div key={channelId ?? guildId ?? '@home'} className="tune-in flex-1 min-h-0 flex flex-col">
                {main}
              </div>
            </main>
            {channel && side ? <ChatSide key={channel.id} channel={channel} /> : null}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Keeps the open tab and the address in step: wherever you go, the open tab goes. When the app
 * starts on plain home (the desktop app always does), it opens where the open tab was. Also the
 * browser keys: Ctrl+T new tab, Ctrl+W close it, Ctrl+Tab and Ctrl+Shift+Tab (or Ctrl+PageDown and
 * Ctrl+PageUp) to move between tabs. Browsers keep some of these for themselves; the desktop app gets them all.
 * Escape takes you back home to Tonight, once nothing else wants it (a dialog, a menu, a panel, a
 * reply, or text you're writing).
 */
function TabSync() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      const was = activeTab()?.path ?? HOME;
      if (pathname.replace(/\/$/, '') === HOME && was !== HOME) {
        const to = tabTarget(was);
        if (to && to !== HOME) {
          navigate(to, { replace: true });
          return;
        }
      }
    }
    setActivePath(pathname.replace(/\/$/, ''));
  }, [pathname, navigate]);

  useEffect(() => {
    const go = (path: string | null) => {
      const to = tabTarget(path);
      if (to) navigate(to);
    };
    const on = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 't' && !e.shiftKey) go(openNewTab());
      else if (k === 'w' && !e.shiftKey) {
        const cur = activeTab();
        if (!cur) return;
        go(closeTab(cur.id));
      }
      else if (k === 'tab' || k === 'pagedown' || k === 'pageup') go(cycleTab(k === 'pageup' || (k === 'tab' && e.shiftKey) ? -1 : 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [navigate]);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (location.pathname.replace(/\/$/, '') === HOME) return;
      // anything open on top gets Escape first (they close themselves)
      if (useUI.getState().sheet || document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return;
      // replying to someone: Escape only lets go of the reply
      const cid = location.pathname.split('/')[3];
      if (cid && useUI.getState().replying[cid]) {
        e.preventDefault();
        useUI.setState((u) => ({ replying: { ...u.replying, [cid]: undefined } }));
        return;
      }
      // text you're writing stays where it is
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && (el as HTMLInputElement).value.trim()))) return;
      e.preventDefault();
      navigate(goTonight());
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [navigate]);
  return null;
}

function EmptyGuild() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
      <span>
        <MoonMark size={64} />
      </span>
      <h2 className="font-display mt-5 text-[22px] font-semibold">No topics yet</h2>
      <p className="text-dust mt-1 max-w-sm">Make one from the space’s menu: click the space’s name at the top.</p>
    </div>
  );
}
