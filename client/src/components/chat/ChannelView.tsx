import { useEffect, useState } from 'react';
import { Hash, Menu, MessageSquare, Phone, Pin, Search, UserPlus, Users, Video, Volume2 } from 'lucide-react';
import { cn } from '../../lib/format';
import { setViewingChannel } from '../../lib/notify';
import { guildPerms, Permissions } from '../../lib/perms';
import { setPrefs, usePrefs } from '../../lib/prefs';
import { dmName, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { openModal, setMobileNav, useUI } from '../../lib/ui';
import { joinVoice, toggleCamera, useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { GroupIcon } from '../layout/DmSidebar';
import { IconButton, Tooltip } from '../ui';
import { CallArea } from '../voice/CallArea';
import { VoiceChannelView } from '../voice/VoiceChannelView';
import { Composer, addFilesToComposer } from './Composer';
import { MemberList, RecipientList } from './MemberList';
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
  const showMembers = usePrefs((p) => p.showMembers);
  const isGuild = !!channel.guildId;
  const isDm = channel.type === 'dm' || channel.type === 'group_dm';
  const inCall = useVoice((s) => s.channelId === channel.id && s.status !== 'idle');
  return (
    <header className="h-12 shrink-0 flex items-center gap-2 px-3 border-b border-black/30 bg-night-2">
      <button className="md:hidden p-1.5 -ml-1 text-dust hover:text-regolith" aria-label="Open navigation" onClick={() => setMobileNav(true)}>
        <Menu size={22} />
      </button>
      {channel.type === 'dm' ? (
        <Avatar userId={other} size={24} status cutout="var(--color-night-2)" />
      ) : channel.type === 'group_dm' ? (
        <GroupIcon size={24} />
      ) : channel.type === 'voice' ? (
        <Volume2 size={22} className="text-shade shrink-0" />
      ) : (
        <Hash size={22} className="text-shade shrink-0" />
      )}
      <h1 className="font-semibold truncate shrink-0 max-w-[45%]">{name}</h1>
      {channel.topic && isGuild ? (
        <>
          <span className="w-px h-6 bg-white/10 mx-1 hidden sm:block" />
          <Tooltip label={channel.topic}>
            <p className="text-sm text-dust truncate hidden sm:block">{channel.topic}</p>
          </Tooltip>
        </>
      ) : null}
      <div className="ml-auto flex items-center gap-0.5 shrink-0">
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
            <IconButton label="Search messages" onClick={() => openModal({ type: 'search', channelId: channel.id })} tooltipSide="bottom">
              <Search size={20} />
            </IconButton>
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
        {isGuild || channel.type === 'group_dm' ? (
          <IconButton
            label={showMembers ? 'Hide member list' : 'Show member list'}
            active={showMembers}
            onClick={() => setPrefs({ showMembers: !showMembers })}
            tooltipSide="bottom"
            className="max-lg:hidden"
          >
            <Users size={20} />
          </IconButton>
        ) : null}
      </div>
    </header>
  );
}

/** Text area of a channel: messages + composer (+ member list). Reused for voice channel chat. */
export function ChatPane({ channel, perms, showMembers }: { channel: Channel; perms: number; showMembers: boolean }) {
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
          <div className="absolute inset-3 z-30 rounded-2xl border-2 border-dashed border-moon/70 bg-night-0/85 flex flex-col items-center justify-center pointer-events-none">
            <p className="text-lg font-semibold">Drop to upload</p>
            <p className="text-dust text-sm mt-1">Files go to {channel.guildId ? `#${channel.name}` : 'this conversation'}</p>
          </div>
        ) : null}
      </div>
      {showMembers && channel.guildId ? <MemberList guildId={channel.guildId} /> : null}
      {showMembers && channel.type === 'group_dm' ? <RecipientList channel={channel} /> : null}
    </div>
  );
}

export function ChannelView({ channel }: { channel: Channel }) {
  const perms = useChannelPerms(channel);
  const showMembers = usePrefs((p) => p.showMembers);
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
            <div className={cn('w-[380px] max-lg:absolute max-lg:inset-y-12 max-lg:right-0 max-lg:z-20 max-lg:w-full max-lg:max-w-md flex flex-col border-l border-black/30 bg-night-2')}>
              <ChatPane channel={channel} perms={perms} showMembers={false} />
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
      <ChatPane channel={channel} perms={perms} showMembers={showMembers} />
    </div>
  );
}
