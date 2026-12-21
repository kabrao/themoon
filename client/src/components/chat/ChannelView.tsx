import { useEffect, useState } from 'react';
import { MessageSquare, PanelLeft, PanelRight, Phone, Pin, Search, UserPlus, Users, Video } from 'lucide-react';
import { cn } from '../../lib/format';
import { setViewingChannel } from '../../lib/notify';
import { guildPerms, Permissions } from '../../lib/perms';
import { dmName, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { openModal, openSheet, useUI } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { sigStyle } from '../../lib/signature';
import { Avatar } from '../Avatar';
import { GroupIcon } from '../layout/bits';
import { IconButton, Tooltip } from '../ui';
import { CallArea } from '../voice/CallArea';
import { VoiceChannelView } from '../voice/VoiceChannelView';
import { Composer, addFilesToComposer } from './Composer';
import { MessageList } from './MessageList';
import { useIsPhone, useIsWide, useRailFits } from '../../lib/phone';
import { setPrefs, usePrefs } from '../../lib/prefs';
import { hasSide } from './ChatBoard';
import { PhoneTitleBar } from '../layout/PhoneHead';

function useChannelPerms(channel: Channel) {
  return useStore((s) =>
    channel.guildId
      ? guildPerms(s, channel.guildId)
      : // DMs: everything a normal member can do
        Permissions.SEND_MESSAGES |
          Permissions.ATTACH_FILES |
          Permissions.ADD_REACTIONS |
          Permissions.CONNECT |
          Permissions.SPEAK |
          Permissions.VIDEO |
          Permissions.MENTION_EVERYONE,
  );
}

export function ChannelHeader({ channel, extra }: { channel: Channel; extra?: React.ReactNode }) {
  // phones: one 48px title bar whose title opens the topics, rooms, search and pins
  const phone = useIsPhone();
  return phone ? <PhoneTitleBar channel={channel} extra={extra} /> : <WideHeader channel={channel} extra={extra} />;
}

/** The name at the top of a chat with a friend or a group. Inside a space the topics row does this job. */
function WideHeader({ channel, extra }: { channel: Channel; extra?: React.ReactNode }) {
  const name = useStore((s) => (channel.guildId ? channel.name : dmName(s, channel)));
  const other = useStore((s) => (channel.type === 'dm' ? ((channel.recipientIds ?? []).find((id) => id !== s.me?.id) ?? null) : null));
  const sub = useStore((s) => {
    if (channel.guildId) return channel.topic || '';
    if (channel.type === 'dm') {
      const u = other ? s.users[other] : null;
      return u?.customStatus || (u ? `@${u.username}` : '');
    }
    return `${channel.recipientIds?.length ?? 0} people`;
  });
  if (channel.guildId) return <h1 className="sr-only">{name}</h1>;
  return (
    <header className="shrink-0 relative z-10 flex items-center gap-3 pl-4 pr-3 md:pl-8 md:pr-6 h-14 max-sm:h-10 max-sm:gap-2 md:h-[58px] chat-head bg-gradient-to-b from-[var(--tab-surf)] to-transparent">
      <ShowChats />
      {channel.type === 'dm' ? (
        <span className="orbit still rounded-full ml-1" style={sigStyle(other)}>
          <Avatar userId={other} size={32} status cutout="var(--color-night-1)" />
        </span>
      ) : channel.type === 'group_dm' ? (
        // on phones the group's name needs the room more than its icon does
        <span className="max-sm:hidden shrink-0">
          <GroupIcon size={32} />
        </span>
      ) : null}
      <div className="min-w-0 flex-1 flex items-baseline gap-3.5">
        <h1 className="font-display text-[26px] max-sm:text-[21px] md:text-[30px] tracking-[-0.01em] truncate leading-none pr-1 shrink-0 max-w-full">{name}</h1>
        {sub ? (
          <Tooltip label={sub}>
            <p className="max-sm:hidden text-[13px] text-shade truncate leading-tight max-w-[56ch] min-w-0">{sub}</p>
          </Tooltip>
        ) : null}
      </div>
      <HeaderActions channel={channel} extra={extra} />
    </header>
  );
}

/** Brings the list of chats back when it's hidden. */
export function ShowChats() {
  const fits = useRailFits();
  const shown = usePrefs((p) => p.showChats);
  if (!fits || shown) return null;
  return (
    <IconButton label="Show all chats" onClick={() => setPrefs({ showChats: true })} tooltipSide="bottom" className="-ml-2">
      <PanelLeft size={20} />
    </IconButton>
  );
}

/** Call, search, pins and the side panel for the open chat. */
export function HeaderActions({ channel, extra }: { channel: Channel; extra?: React.ReactNode }) {
  const name = useStore((s) => (channel.guildId ? channel.name : dmName(s, channel)));
  const isDm = channel.type === 'dm' || channel.type === 'group_dm';
  const wide = useIsWide();
  const side = usePrefs((p) => (channel.guildId ? p.showSpacePanel : p.showMembers));
  // a room's chat takes the side panel's place while it's open
  const roomChat = useUI((s) => channel.type === 'voice' && s.voiceChatOpen);
  const sideToggle = wide && hasSide(channel) && !roomChat;
  const inCall = useVoice((s) => s.channelId === channel.id && s.status !== 'idle');
  return (
      <div className="ml-auto flex items-center gap-1 shrink-0">
        <div className="flex items-center gap-0.5">
        {extra}
        {isDm && !inCall && !(sideToggle && side) ? (
          <>
            <IconButton label="Start voice call" onClick={() => void joinVoice(channel.id)} tooltipSide="bottom">
              <Phone size={20} />
            </IconButton>
            <IconButton
              label="Start video call"
              tooltipSide="bottom"
              onClick={async () => {
                void joinVoice(channel.id, { video: true });
              }}
            >
              <Video size={21} />
            </IconButton>
          </>
        ) : null}
        {channel.type !== 'voice' ? (
          <>
            <IconButton label={`Search ${channel.guildId ? name : 'this chat'}`} onClick={() => openModal({ type: 'search', channelId: channel.id })} tooltipSide="bottom">
              <Search size={19} />
            </IconButton>
            <IconButton label="Pinned messages" onClick={() => openModal({ type: 'pins', channelId: channel.id })} tooltipSide="bottom">
              <Pin size={20} />
            </IconButton>
          </>
        ) : null}
        {channel.type === 'group_dm' ? (
          // on phones this lives at the top of the group's people list instead, so the name isn't cut
          <IconButton label="Add friends to the group" className="max-sm:hidden" onClick={() => openModal({ type: 'newDm', addToChannelId: channel.id })} tooltipSide="bottom">
            <UserPlus size={20} />
          </IconButton>
        ) : null}
        {sideToggle ? (
          <IconButton label={side ? 'Hide the side panel' : channel.type === 'dm' ? 'Show their profile' : 'Show who’s here'} active={side} onClick={() => setPrefs(channel.guildId ? { showSpacePanel: !side } : { showMembers: !side })} tooltipSide="bottom">
            <PanelRight size={20} />
          </IconButton>
        ) : null}
        {channel.guildId && !sideToggle ? (
          <IconButton label="Everyone in this space" onClick={() => openSheet({ type: 'people', guildId: channel.guildId })} tooltipSide="bottom">
            <Users size={20} />
          </IconButton>
        ) : null}
        {channel.type === 'group_dm' && !sideToggle ? (
          <IconButton label="People in this group" onClick={() => openSheet({ type: 'people', guildId: null, channelId: channel.id })} tooltipSide="bottom">
            <Users size={20} />
          </IconButton>
        ) : null}
        </div>
      </div>
  );
}

export function VoiceChatToggle() {
  const open = useUI((s) => s.voiceChatOpen);
  return (
    <IconButton label={open ? 'Hide chat' : 'Show chat'} active={open} tooltipSide="bottom" onClick={() => useUI.setState({ voiceChatOpen: !open })}>
      <MessageSquare size={20} />
    </IconButton>
  );
}

/** Text area of a channel: messages + composer (+ member list). Reused for voice channel chat. */
export function ChatPane({ channel, perms }: { channel: Channel; perms: number }) {
  const [drag, setDrag] = useState(false);
  return (
    <div className="flex-1 flex min-h-0">
      <div
        className="flex-1 flex flex-col min-w-0 relative"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setDrag(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDrag(false);
          addFilesToComposer(channel.id, Array.from(e.dataTransfer.files));
        }}
      >
        <MessageList channel={channel} perms={perms} />
        <Composer channel={channel} perms={perms} />
        {drag ? (
          <div className="pop-in absolute inset-3 z-30 rounded-sheet border-2 border-dashed border-moon/70 bg-night-0/85 backdrop-blur-sm flex flex-col items-center justify-center pointer-events-none">
            <p className="text-lg font-semibold">Drop to upload</p>
            <p className="text-dust text-sm mt-1">Files go to {channel.guildId ? channel.name : 'this chat'}</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ChannelView({ channel }: { channel: Channel }) {
  const perms = useChannelPerms(channel);
  const voiceChatOpen = useUI((s) => s.voiceChatOpen);

  useEffect(() => {
    setViewingChannel(channel.id);
    return () => setViewingChannel(null);
  }, [channel.id]);

  if (channel.type === 'voice') {
    return (
      <div className="flex-1 flex flex-col min-h-0">
        <ChannelHeader channel={channel} extra={<VoiceChatToggle />} />
        <div className="flex-1 flex min-h-0">
          <VoiceChannelView channel={channel} />
          {voiceChatOpen ? (
            <div className={cn('slide-in-right w-[380px] max-lg:absolute max-lg:top-14 max-md:top-12 md:max-lg:top-[58px] max-lg:bottom-0 max-lg:right-0 max-lg:z-20 max-lg:w-full max-lg:max-w-md flex flex-col border-l border-white/[0.05] bg-night-2')}>
              <ChatPane channel={channel} perms={perms} />
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  // one focused column, not a full-width wall of text (your chats and the chat's card sit beside it: AppShell)
  return (
    <div className="chat-col flex-1 flex min-h-0 w-full mx-auto">
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        <ChannelHeader channel={channel} />
        {channel.type === 'dm' || channel.type === 'group_dm' ? <CallArea channel={channel} /> : null}
        <ChatPane channel={channel} perms={perms} />
      </div>
    </div>
  );
}
