// Shared API + realtime types used by both the server and the client.
// IDs are "snowflakes": 64-bit, time-sortable integers sent as strings.

export type Snowflake = string;

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';
export type StatusSetting = 'online' | 'idle' | 'dnd' | 'invisible';

export interface PublicUser {
  id: Snowflake;
  username: string;
  displayName: string | null;
  /** Storage key, e.g. "avatars/123/ab12cd". URL is /files/<key>.webp (static frame: <key>_s.webp when animated). */
  avatar: string | null;
  avatarAnimated: boolean;
  banner: string | null;
  bannerAnimated: boolean;
  accentColor: number | null;
  bio: string;
  customStatus: string;
  createdAt: string;
}

/**
 * What someone is playing right now, read by their desktop app from the system's "now playing"
 * (only if they turned sharing on). Never stored: it lives in the server's memory while they're online.
 */
export interface Activity {
  kind: 'listening' | 'watching';
  /** song or video title */
  title: string;
  /** artist or channel; '' when the player doesn't say */
  by: string;
  /** where it plays, e.g. "Spotify", "YouTube", "Chrome" */
  source: string;
}

export interface SelfUser extends PublicUser {
  status: StatusSetting;
  isAdmin: boolean;
  /** two-step login with an authenticator app is on */
  mfaEnabled: boolean;
}

/** POST /auth/login (and /auth/reset): either logged in, or a code is needed next. */
export type LoginResponse =
  | { user: SelfUser; mfaRequired?: undefined }
  | { mfaRequired: true; ticket: string };

export interface Guild {
  id: Snowflake;
  name: string;
  icon: string | null;
  iconAnimated: boolean;
  ownerId: Snowflake;
  createdAt: string;
}

export interface Role {
  id: Snowflake;
  guildId: Snowflake;
  name: string;
  /** 0xRRGGBB, or null for the default color */
  color: number | null;
  permissions: number;
  /** Higher = more important. The @everyone role is always 0. */
  position: number;
  hoist: boolean;
  mentionable: boolean;
  isDefault: boolean;
}

export interface Member {
  guildId: Snowflake;
  userId: Snowflake;
  nickname: string | null;
  /** Role IDs (excluding @everyone) */
  roles: Snowflake[];
  joinedAt: string;
  /** Timed out until this time (ISO), or null. While timed out they can read and listen, nothing more. */
  timeoutUntil: string | null;
}

/** One line of a space's history (Space settings → History). */
export type AuditAction =
  | 'member.kick'
  | 'member.ban'
  | 'member.unban'
  | 'member.timeout'
  | 'member.timeout_end'
  | 'member.roles'
  | 'member.nickname'
  | 'member.disconnect'
  | 'role.create'
  | 'role.update'
  | 'role.delete'
  | 'space.update'
  | 'space.transfer'
  | 'channel.create'
  | 'channel.update'
  | 'channel.delete'
  | 'invite.create'
  | 'invite.delete'
  | 'emoji.create'
  | 'emoji.delete';

export interface AuditEntry {
  id: Snowflake;
  action: AuditAction;
  actorId: Snowflake | null;
  targetUserId: Snowflake | null;
  /** Small, action-specific facts: names, reasons, what changed. Plain strings and numbers only. */
  details: Record<string, string | number | boolean | string[] | null>;
  createdAt: string;
}

export interface CustomEmoji {
  id: Snowflake;
  guildId: Snowflake;
  name: string;
  animated: boolean;
  creatorId: Snowflake | null;
}

export type ChannelType = 'text' | 'voice' | 'category' | 'dm' | 'group_dm';

export interface Channel {
  id: Snowflake;
  type: ChannelType;
  guildId: Snowflake | null;
  name: string;
  topic: string;
  parentId: Snowflake | null;
  position: number;
  lastMessageId: Snowflake | null;
  /** DMs / group DMs only: everyone in the conversation, including you */
  recipientIds?: Snowflake[];
  /** Group DMs only */
  ownerId?: Snowflake | null;
  /** DMs only: closed from your DM list (re-opens on new message) */
  hidden?: boolean;
}

export interface GuildBundle {
  guild: Guild;
  roles: Role[];
  members: Member[];
  channels: Channel[];
  emojis: CustomEmoji[];
}

export interface Attachment {
  id: Snowflake;
  filename: string;
  contentType: string;
  size: number;
  width: number | null;
  height: number | null;
  /** Full file URL */
  url: string;
  /** Smaller preview for big images (null = use url) */
  previewUrl: string | null;
  spoiler: boolean;
}

export interface GifEmbed {
  type: 'gif';
  provider: 'klipy' | 'giphy';
  id: string;
  title: string;
  /** Animated GIF url */
  gif: string;
  /** Video version (smaller, preferred for display when present) */
  mp4: string | null;
  webm: string | null;
  /** Small preview (used in picker) */
  preview: string;
  width: number;
  height: number;
}

export type Embed = GifEmbed;

export interface Reaction {
  /** Unicode emoji, or a custom emoji token like <:name:id> / <a:name:id> */
  emoji: string;
  userIds: Snowflake[];
}

export interface ReplyPreview {
  id: Snowflake;
  authorId: Snowflake | null;
  content: string;
  hasAttachments: boolean;
  hasEmbeds: boolean;
}

export type MessageType = 'default' | 'reply' | 'call' | 'member_join' | 'pin' | 'group_add' | 'group_remove' | 'group_rename';

export interface CallInfo {
  participants: Snowflake[];
  /** People who pressed Decline and never joined */
  declined?: Snowflake[];
  endedAt: string | null;
}

export interface Message {
  id: Snowflake;
  channelId: Snowflake;
  guildId: Snowflake | null;
  authorId: Snowflake | null;
  type: MessageType;
  content: string;
  attachments: Attachment[];
  embeds: Embed[];
  reactions: Reaction[];
  mentions: Snowflake[];
  mentionRoles: Snowflake[];
  mentionEveryone: boolean;
  replyToId: Snowflake | null;
  /** null with replyToId set = the original message was deleted */
  replyTo: ReplyPreview | null;
  pinned: boolean;
  editedAt: string | null;
  createdAt: string;
  call?: CallInfo;
  /** System message extras (e.g. who was added to a group) */
  meta?: Record<string, unknown> | null;
  /** Echoed back to the sender for optimistic UI */
  nonce?: string;
}

/** What a viewer really receives of a screen share, measured on their side. */
export interface StreamSeen {
  width: number;
  height: number;
  fps: number;
  /** kilobits per second */
  kbps: number;
}

export interface VoiceState {
  userId: Snowflake;
  channelId: Snowflake;
  guildId: Snowflake | null;
  selfMute: boolean;
  selfDeaf: boolean;
  selfVideo: boolean;
  selfStream: boolean;
  joinedAt: string;
}

export interface CallState {
  channelId: Snowflake;
  /** Users being rung right now */
  ringing: Snowflake[];
  /** Users who pressed Decline since the last ring */
  declined?: Snowflake[];
  startedBy: Snowflake;
  startedAt: string;
  messageId: Snowflake;
}

export type RelationshipType = 'friend' | 'incoming' | 'outgoing';

export interface Relationship {
  userId: Snowflake;
  type: RelationshipType;
  since: string;
}

export interface ReadState {
  channelId: Snowflake;
  lastReadId: Snowflake;
  mentionCount: number;
}

export interface ReadyPayload {
  user: SelfUser;
  guilds: GuildBundle[];
  privateChannels: Channel[];
  users: PublicUser[];
  presences: Record<Snowflake, PresenceStatus>;
  /** What people are playing, only for those sharing it (missing = nothing) */
  activities?: Record<Snowflake, Activity>;
  voiceStates: VoiceState[];
  calls: CallState[];
  readStates: ReadState[];
  relationships: Relationship[];
  /** People this user has blocked */
  blockedIds: Snowflake[];
}

export interface AppConfig {
  appName: string;
  /** true when no account exists yet: the first person to register becomes the admin */
  needsSetup: boolean;
  registration: 'open' | 'invite' | 'closed';
  gifProvider: 'klipy' | 'giphy' | null;
  voiceEnabled: boolean;
  maxUploadMb: number;
  version: string;
}

export interface InvitePreview {
  code: string;
  guild: Pick<Guild, 'id' | 'name' | 'icon' | 'iconAnimated'>;
  inviter: Pick<PublicUser, 'id' | 'username' | 'displayName' | 'avatar' | 'avatarAnimated'> | null;
  memberCount: number;
  onlineCount: number;
  expiresAt: string | null;
}

export interface Invite {
  code: string;
  guildId: Snowflake;
  inviterId: Snowflake | null;
  maxUses: number | null;
  uses: number;
  expiresAt: string | null;
  createdAt: string;
}

export interface Ban {
  user: PublicUser;
  reason: string;
  createdAt: string;
  /** Who banned them (null if that account is gone) */
  bannedById: Snowflake | null;
}

export interface GifResult {
  id: string;
  title: string;
  gif: string;
  mp4: string | null;
  webm: string | null;
  preview: string;
  width: number;
  height: number;
  /** A bigger copy of the GIF, used when it becomes a profile picture or banner (missing = use gif) */
  hd?: string | null;
}

export interface GifPage {
  results: GifResult[];
  next: string | null;
}

export interface SessionInfo {
  id: string;
  userAgent: string;
  ip: string;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

// ---------------- Realtime (Socket.IO) ----------------

export interface ServerToClientEvents {
  ready: (p: ReadyPayload) => void;
  'self:update': (u: SelfUser) => void;
  'user:update': (u: PublicUser) => void;

  'guild:create': (p: GuildBundle & { users: PublicUser[]; presences: Record<Snowflake, PresenceStatus>; activities?: Record<Snowflake, Activity>; voiceStates: VoiceState[] }) => void;
  'guild:update': (g: Guild) => void;
  'guild:delete': (p: { id: Snowflake }) => void;

  'channel:create': (c: Channel) => void;
  'channel:update': (c: Channel) => void;
  'channel:delete': (p: { id: Snowflake; guildId: Snowflake | null }) => void;

  'role:upsert': (r: Role) => void;
  'role:delete': (p: { id: Snowflake; guildId: Snowflake }) => void;

  'emoji:upsert': (e: CustomEmoji) => void;
  'emoji:delete': (p: { id: Snowflake; guildId: Snowflake }) => void;

  'member:add': (p: { member: Member; user: PublicUser; presence: PresenceStatus }) => void;
  'member:update': (m: Member) => void;
  'member:remove': (p: { guildId: Snowflake; userId: Snowflake }) => void;

  'message:create': (m: Message) => void;
  'message:update': (m: Message) => void;
  /** lastMessageId: the chat's newest message now, when the deleted one was the newest */
  'message:delete': (p: { id: Snowflake; channelId: Snowflake; lastMessageId?: Snowflake | null }) => void;
  'reaction:add': (p: { messageId: Snowflake; channelId: Snowflake; emoji: string; userId: Snowflake }) => void;
  'reaction:remove': (p: { messageId: Snowflake; channelId: Snowflake; emoji: string; userId: Snowflake }) => void;

  typing: (p: { channelId: Snowflake; userId: Snowflake }) => void;
  presence: (p: { userId: Snowflake; status: PresenceStatus }) => void;
  /** Someone started or stopped playing something (null = nothing now). */
  activity: (p: { userId: Snowflake; activity: Activity | null }) => void;

  'voice:state': (v: VoiceState) => void;
  'voice:remove': (p: { userId: Snowflake; channelId: Snowflake }) => void;
  /** What one viewer really gets of your screen share (sent to the person sharing only). */
  'stream:seen': (p: StreamSeen & { from: Snowflake }) => void;
  /** Tells this client to drop its voice connection (joined elsewhere, kicked, etc.) */
  'voice:force-leave': (p: { reason: string }) => void;

  /** The watch session in your call started, changed or ended (null) */
  'watch:session': (p: { channelId: Snowflake; session: WatchSession | null }) => void;
  'watch:state': (p: { channelId: Snowflake } & WatchState) => void;
  /** To the leader only: a friend asks for something */
  'watch:req': (p: { from: Snowflake } & WatchRequest) => void;

  'call:update': (c: CallState) => void;
  'call:delete': (p: { channelId: Snowflake }) => void;

  'read:update': (r: ReadState) => void;
  'relationship:update': (p: { relationship: Relationship; user: PublicUser }) => void;
  'block:update': (p: { userId: Snowflake; blocked: boolean; user?: PublicUser }) => void;
  'relationship:remove': (p: { userId: Snowflake }) => void;
}

/** Watching a page together in a call (desktop app): one person opens it, everyone's copy follows. */
export interface WatchSession {
  channelId: Snowflake;
  /** the person who started it and leads it */
  hostId: Snowflake;
  url: string;
  title: string;
  /** friends may play, pause, jump and change the episode too */
  allowControl: boolean;
  startedAt: string;
}

/** Where the leader's video is. at: the server's clock (ms) when this was true. */
export interface WatchState {
  t: number;
  paused: boolean;
  rate: number;
  at: number;
}

/** A friend asks the leader to do something (only passed on while friends may control). */
export interface WatchRequest {
  action: 'play' | 'pause' | 'seek' | 'nav';
  t?: number;
  url?: string;
}

export interface VoiceFlags {
  selfMute: boolean;
  selfDeaf: boolean;
  selfVideo: boolean;
  selfStream: boolean;
}

export interface ClientToServerEvents {
  typing: (channelId: Snowflake) => void;
  /** rejoin: coming back after a lost connection (or a server restart), not starting anything new. */
  'voice:join': (p: { channelId: Snowflake; rejoin?: boolean } & VoiceFlags, ack: (res: { ok: boolean; error?: string }) => void) => void;
  'voice:update': (p: VoiceFlags) => void;
  /** A viewer tells the person sharing what their stream really looks like on the viewer's side. */
  'stream:seen': (p: StreamSeen & { to: Snowflake }) => void;
  'voice:leave': () => void;
  /** Start watching a page in your call (you lead it). */
  'watch:start': (p: { url: string; title?: string }, ack: (res: { ok: boolean; error?: string }) => void) => void;
  'watch:stop': () => void;
  /** The current session in your call, and the server's clock (also used to line clocks up). */
  'watch:get': (ack: (res: { session: WatchSession | null; now: number }) => void) => void;
  /** Leader only */
  'watch:nav': (p: { url: string; title?: string }) => void;
  'watch:state': (p: Omit<WatchState, 'at'>) => void;
  'watch:control': (allowed: boolean) => void;
  /** Friends: ask the leader (ignored unless friends may control) */
  'watch:req': (p: WatchRequest) => void;
  'call:ring': (channelId: Snowflake) => void;
  'call:decline': (channelId: Snowflake) => void;
  'presence:idle': (idle: boolean) => void;
  /** What this device is playing now (null = nothing, or sharing turned off). */
  'activity:set': (a: Activity | null) => void;
  /** The window or tab is hidden (minimised, in the tray, another tab). Doesn't change presence; it lets phone notifications through. */
  'presence:hidden': (hidden: boolean) => void;
}

// ---------------- Permissions ----------------

export const Permissions = {
  ADMINISTRATOR: 1 << 0,
  MANAGE_GUILD: 1 << 1,
  MANAGE_ROLES: 1 << 2,
  MANAGE_CHANNELS: 1 << 3,
  KICK_MEMBERS: 1 << 4,
  BAN_MEMBERS: 1 << 5,
  CREATE_INVITE: 1 << 6,
  MANAGE_MESSAGES: 1 << 7,
  MENTION_EVERYONE: 1 << 8,
  MANAGE_EMOJIS: 1 << 9,
  SEND_MESSAGES: 1 << 10,
  ATTACH_FILES: 1 << 11,
  ADD_REACTIONS: 1 << 12,
  CONNECT: 1 << 13,
  SPEAK: 1 << 14,
  VIDEO: 1 << 15,
  MOVE_MEMBERS: 1 << 16,
  CHANGE_NICKNAME: 1 << 17,
  MANAGE_NICKNAMES: 1 << 18,
} as const;

export type PermissionName = keyof typeof Permissions;

export const ALL_PERMISSIONS = Object.values(Permissions).reduce((a, b) => a | b, 0);

export const DEFAULT_EVERYONE_PERMISSIONS =
  Permissions.CREATE_INVITE |
  Permissions.SEND_MESSAGES |
  Permissions.ATTACH_FILES |
  Permissions.ADD_REACTIONS |
  Permissions.CONNECT |
  Permissions.SPEAK |
  Permissions.VIDEO |
  Permissions.CHANGE_NICKNAME;

export const PERMISSION_INFO: { key: PermissionName; label: string; description: string }[] = [
  { key: 'ADMINISTRATOR', label: 'Administrator', description: 'Every permission, and can do anything except delete the space. Give this carefully.' },
  { key: 'MANAGE_GUILD', label: 'Manage the space', description: 'Change the space name and icon, and see all invites.' },
  { key: 'MANAGE_ROLES', label: 'Manage roles', description: 'Create and edit roles below their highest role, and give them to people.' },
  { key: 'MANAGE_CHANNELS', label: 'Manage topics and rooms', description: 'Create, edit, reorder and delete topics, rooms and groups of tabs.' },
  { key: 'MANAGE_EMOJIS', label: 'Manage emojis', description: 'Upload, rename and delete custom emojis.' },
  { key: 'KICK_MEMBERS', label: 'Remove and time out people', description: 'Remove people from the space (they can come back with an invite), or time them out so they can only read and listen for a while (mods lose their powers too).' },
  { key: 'BAN_MEMBERS', label: 'Ban people', description: 'Remove people and stop them from coming back.' },
  { key: 'CREATE_INVITE', label: 'Make invites', description: 'Make invite links to bring friends in.' },
  { key: 'CHANGE_NICKNAME', label: 'Change nickname', description: 'Change their own nickname in this space.' },
  { key: 'MANAGE_NICKNAMES', label: 'Manage nicknames', description: 'Change other people’s nicknames.' },
  { key: 'SEND_MESSAGES', label: 'Send messages', description: 'Send messages in topics.' },
  { key: 'ATTACH_FILES', label: 'Attach files', description: 'Upload images, videos and files.' },
  { key: 'ADD_REACTIONS', label: 'Add reactions', description: 'React to messages with emoji.' },
  { key: 'MENTION_EVERYONE', label: 'Mention everyone', description: 'Ping the whole space by typing @everyone or @here.' },
  { key: 'MANAGE_MESSAGES', label: 'Manage messages', description: 'Delete other people’s messages and pin messages.' },
  { key: 'CONNECT', label: 'Join rooms', description: 'Join voice rooms.' },
  { key: 'SPEAK', label: 'Speak', description: 'Talk in rooms.' },
  { key: 'VIDEO', label: 'Camera and screen share', description: 'Turn on their camera and share their screen in rooms.' },
  { key: 'MOVE_MEMBERS', label: 'Disconnect people', description: 'Kick people out of rooms.' },
];

/**
 * What a timeout takes away: everything except joining rooms to listen. That includes mod powers, so a
 * timed-out mod can't keep banning people or "post" through topic names. Admins are never timed out.
 */
export const TIMEOUT_DENIED = ALL_PERMISSIONS & ~Permissions.CONNECT & ~Permissions.ADMINISTRATOR;

/** Timeout lengths offered in the app (minutes). The server accepts anything up to 28 days. */
export const TIMEOUT_CHOICES: { minutes: number; label: string }[] = [
  { minutes: 5, label: '5 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 24 * 60, label: '1 day' },
  { minutes: 7 * 24 * 60, label: '1 week' },
];
export const TIMEOUT_MAX_MINUTES = 28 * 24 * 60;

export function isTimedOut(timeoutUntil: string | null | undefined, now = Date.now()): boolean {
  return !!timeoutUntil && Date.parse(timeoutUntil) > now;
}

/**
 * Apply a timeout to someone's permissions. Admins (and the owner, who has every permission) can't be
 * timed out: they could just lift it themselves.
 */
export function applyTimeout(perms: number, timeoutUntil: string | null | undefined, now = Date.now()): number {
  if (!isTimedOut(timeoutUntil, now)) return perms;
  if ((perms & Permissions.ADMINISTRATOR) === Permissions.ADMINISTRATOR) return perms;
  return perms & ~TIMEOUT_DENIED;
}

export function hasPermission(perms: number, perm: number): boolean {
  if ((perms & Permissions.ADMINISTRATOR) === Permissions.ADMINISTRATOR) return true;
  return (perms & perm) === perm;
}

/** Limits shared by client + server */
export const Limits = {
  USERNAME_MIN: 2,
  USERNAME_MAX: 32,
  DISPLAY_NAME_MAX: 32,
  PASSWORD_MIN: 8,
  PASSWORD_MAX: 256,
  BIO_MAX: 190,
  CUSTOM_STATUS_MAX: 128,
  ACTIVITY_TEXT_MAX: 128,
  ACTIVITY_SOURCE_MAX: 32,
  MESSAGE_MAX: 4000,
  GUILD_NAME_MAX: 100,
  CHANNEL_NAME_MAX: 100,
  TOPIC_MAX: 1024,
  ROLE_NAME_MAX: 100,
  NICKNAME_MAX: 32,
  EMOJI_NAME_MIN: 2,
  EMOJI_NAME_MAX: 32,
  MAX_ATTACHMENTS: 10,
  GROUP_DM_MAX: 10,
  MAX_GUILD_EMOJIS: 200,
} as const;

export const USERNAME_REGEX = /^[a-z0-9_.]+$/;
export const EMOJI_NAME_REGEX = /^[A-Za-z0-9_]+$/;

/** A picture or banner someone used before, kept for a while so they can switch back. */
export interface RecentPicture {
  key: string;
  animated: boolean;
  createdAt: string;
}
