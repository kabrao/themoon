import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft, Headphones, MessageSquare, MessagesSquare, Phone, Pin, Search, UserPlus, Users, Video } from 'lucide-react';
import { cn } from '../../lib/format';
import { setViewingChannel } from '../../lib/notify';
import { guildPerms, Permissions } from '../../lib/perms';
import { dmName, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { openModal, openSheet, useUI } from '../../lib/ui';
import { joinVoice, toggleCamera, useVoice } from '../../voice/voice';
import { sigStyle } from '../../lib/signature';
import { Avatar, GuildIcon } from '../Avatar';
import { GroupIcon } from '../layout/bits';
import { IconButton, Tooltip } from '../ui';
import { CallArea } from '../voice/CallArea';
import { VoiceChannelView } from '../voice/VoiceChannelView';
import { Composer, addFilesToComposer } from './Composer';
import { MessageList } from './MessageList';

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
  const name = useStore((s) => (channel.guildId ? channel.name : dmName(s, channel)));
  const other = useStore((s) => (channel.type === 'dm' ? ((channel.recipientIds ?? []).find((id) => id !== s.me?.id) ?? null) : null));
  const guild = useStore((s) => (channel.guildId ? s.guilds[channel.guildId] : null));
  const navigate = useNavigate();
  const isDm = channel.type === 'dm' || channel.type === 'group_dm';
  const inCall = useVoice((s) => s.channelId === channel.id && s.status !== 'idle');
  const sub = useStore((s) => {
    if (channel.guildId) return channel.topic || (s.guilds[channel.guildId]?.name ?? '');
    if (channel.type === 'dm') {
      const u = other ? s.users[other] : null;
      return u?.customStatus || (u ? `@${u.username}` : '');
    }
    return `${channel.recipientIds?.length ?? 0} people`;
  });
  return (
    <header className="shrink-0 relative z-10 flex items-center md:items-end gap-3 pl-2 pr-3 md:pl-8 md:pr-6 h-16 md:h-[92px] md:pb-4 border-b hairline">
      <button onClick={() => navigate('/channels/@me')} aria-label="Back to the list" className="press md:hidden w-10 h-10 -mr-1 rounded-xl text-dust hover:text-regolith flex items-center justify-center shrink-0">
        <ArrowLeft size={20} />
      </button>
      {channel.type === 'dm' ? (
        <span className="orbit still rounded-full md:mb-1" style={sigStyle(other)}>
          <Avatar userId={other} size={38} status cutout="var(--color-night-2)" />
        </span>
      ) : channel.type === 'group_dm' ? (
        <GroupIcon size={38} />
      ) : (
        <span className="relative shrink-0 w-9 h-9 rounded-full ring-1 ring-white/[0.1] text-dust flex items-center justify-center md:hidden">
          {channel.type === 'voice' ? <Headphones size={18} /> : <MessagesSquare size={17} />}
          {guild ? <GuildIcon guild={guild} size={16} className="!absolute -bottom-1 -right-1 !rounded-md ring-2 ring-night-2" /> : null}
        </span>
      )}
      <div className="min-w-0 flex-1 md:flex md:items-baseline md:gap-5">
        <h1 className="font-display text-[26px] md:text-[52px] truncate leading-none pr-1 shrink-0 max-w-full">{name}</h1>
        {sub ? (
          <Tooltip label={sub}>
            <p className="text-[12.5px] md:text-[14px] text-dust md:text-shade truncate leading-tight mt-0.5 max-w-[48ch] min-w-0">{sub}</p>
          </Tooltip>
        ) : null}
      </div>
      <div className="ml-auto flex items-center gap-1 shrink-0">
        {channel.type !== 'voice' ? (
          <button
            onClick={() => openModal({ type: 'search', channelId: channel.id })}
            className="press hidden lg:flex items-center gap-2 h-9 w-[200px] mr-2 pl-3.5 pr-2 rounded-full ring-1 ring-white/[0.1] text-shade text-[13px] hover:text-regolith hover:ring-moon/40 transition-colors"
          >
            <Search size={15} className="shrink-0" />
            <span className="truncate">Search {channel.guildId ? name : 'this chat'}</span>
          </button>
        ) : null}
        <div className="flex items-center gap-0.5 rounded-full ring-1 ring-white/[0.1] p-0.5">
        {extra}
        {isDm && !inCall ? (
          <>
            <IconButton label="Start voice call" onClick={() => void joinVoice(channel.id)} tooltipSide="bottom">
              <Phone size={20} />
            </IconButton>
            <IconButton
              label="Start video call"
              tooltipSide="bottom"
              onClick={async () => {
                if (await joinVoice(channel.id)) void toggleCamera();
              }}
            >
              <Video size={21} />
            </IconButton>
          </>
        ) : null}
        {channel.type !== 'voice' ? (
          <>
            <span className="lg:hidden">
              <IconButton label="Search messages" onClick={() => openModal({ type: 'search', channelId: channel.id })} tooltipSide="bottom">
                <Search size={20} />
              </IconButton>
            </span>
            <IconButton label="Pinned messages" onClick={() => openModal({ type: 'pins', channelId: channel.id })} tooltipSide="bottom">
              <Pin size={20} />
            </IconButton>
          </>
        ) : null}
        {channel.type === 'group_dm' ? (
          <IconButton label="Add friends to the group" onClick={() => openModal({ type: 'newDm', addToChannelId: channel.id })} tooltipSide="bottom">
            <UserPlus size={20} />
          </IconButton>
        ) : null}
        {channel.guildId ? (
          <IconButton label="Everyone in this space" onClick={() => openSheet({ type: 'people', guildId: channel.guildId })} tooltipSide="bottom">
            <Users size={20} />
          </IconButton>
        ) : null}
        {channel.type === 'group_dm' ? (
          <IconButton label="People in this group" onClick={() => openSheet({ type: 'people', guildId: null, channelId: channel.id })} tooltipSide="bottom">
            <Users size={20} />
          </IconButton>
        ) : null}
        </div>
      </div>
    </header>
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
        <ChannelHeader
          channel={channel}
          extra={
            <IconButton
              label={voiceChatOpen ? 'Hide chat' : 'Show chat'}
              active={voiceChatOpen}
              tooltipSide="bottom"
              onClick={() => useUI.setState({ voiceChatOpen: !voiceChatOpen })}
            >
              <MessageSquare size={20} />
            </IconButton>
          }
        />
        <div className="flex-1 flex min-h-0">
          <VoiceChannelView channel={channel} />
          {voiceChatOpen ? (
            <div className={cn('slide-in-right w-[380px] max-lg:absolute max-lg:top-16 md:max-lg:top-[92px] max-lg:bottom-0 max-lg:right-0 max-lg:z-20 max-lg:w-full max-lg:max-w-md flex flex-col border-l border-white/[0.05] bg-night-2')}>
              <ChatPane channel={channel} perms={perms} />
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <ChannelHeader channel={channel} />
      {channel.type === 'dm' || channel.type === 'group_dm' ? <CallArea channel={channel} /> : null}
      <ChatPane channel={channel} perms={perms} />
    </div>
  );
}
