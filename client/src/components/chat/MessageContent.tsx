import { memo, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { cn } from '../../lib/format';
import { EMOJI_RE, isEmojiOnly, parseMarkdown, type MdNode } from '../../lib/markdown';
import { displayName, getState, useStore } from '../../lib/store';
import { openProfile } from '../../lib/ui';
import { emojiUrl } from '../../lib/urls';
import { Tooltip } from '../ui';
import { personProps } from '../profile/personMenu';

/** Enter or Space on a clickable span acts like a click, for keyboard users. */
function keyClick(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    e.currentTarget.click();
  }
}

function Spoiler({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className={cn('spoiler', open && 'revealed')}
      onClick={(e) => {
        if (!open) {
          e.stopPropagation();
          setOpen(true);
        }
      }}
      role={open ? undefined : 'button'}
      tabIndex={open ? undefined : 0}
      onKeyDown={open ? undefined : keyClick}
      aria-label={open ? undefined : 'Spoiler, click to show'}
    >
      {children}
    </span>
  );
}

function UserMention({ id, guildId }: { id: string; guildId: string | null }) {
  const name = useStore((s) => (s.users[id] ? displayName(s, id, guildId) : 'unknown-user'));
  const isMe = useStore((s) => s.me?.id === id);
  return (
    <span
      className={cn('mention', isMe && 'mention-me')}
      role="button"
      tabIndex={0}
      onKeyDown={keyClick}
      onClick={(e) => openProfile({ userId: id, guildId, rect: e.currentTarget.getBoundingClientRect(), side: 'right' })}
      {...personProps(id, guildId)}
    >
      @{name}
    </span>
  );
}

function RoleMention({ id, guildId }: { id: string; guildId: string | null }) {
  const role = useStore((s) => (guildId ? s.roles[guildId]?.[id] : undefined));
  const color = role?.color != null ? '#' + role.color.toString(16).padStart(6, '0') : undefined;
  return (
    <span className="mention" style={color ? { color, background: color + '26' } : undefined}>
      @{role?.name ?? 'deleted-role'}
    </span>
  );
}

function ChannelMention({ id }: { id: string }) {
  const ch = useStore((s) => s.channels[id]);
  const navigate = useNavigate();
  if (!ch || !ch.guildId) return <span className="mention">a missing topic</span>;
  return (
    <span className="mention" role="link" tabIndex={0} onKeyDown={keyClick} onClick={() => navigate(`/channels/${ch.guildId}/${ch.id}`)}>
      {ch.type === 'voice' ? '🎧 ' : '💬 '}
      {ch.name}
    </span>
  );
}

function CustomEmojiImg({ id, name, animated }: { id: string; name: string; animated: boolean }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <>:{name}:</>;
  return (
    <Tooltip label={`:${name}:`}>
      <img className="emoji" src={emojiUrl(id, animated, true)} alt={`:${name}:`} draggable={false} onError={() => setBroken(true)} />
    </Tooltip>
  );
}

function renderText(v: string, key: string): ReactNode {
  // wrap unicode emoji so jumbo sizing can target them
  const parts: ReactNode[] = [];
  let last = 0;
  EMOJI_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = EMOJI_RE.exec(v))) {
    if (m.index > last) parts.push(v.slice(last, m.index));
    parts.push(
      <span key={`${key}e${i++}`} className="uemoji">
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last === 0) return v;
  if (last < v.length) parts.push(v.slice(last));
  return parts;
}

function LinkNode({ node, children }: { node: Extract<MdNode, { t: 'link' }>; children: ReactNode }) {
  const title = node.masked ? node.href : undefined;
  return (
    <a href={node.href} target="_blank" rel="noopener noreferrer nofollow ugc" title={title}>
      {children}
    </a>
  );
}

function render(nodes: MdNode[], guildId: string | null, keyPrefix = ''): ReactNode[] {
  return nodes.map((n, i) => {
    const key = keyPrefix + i;
    switch (n.t) {
      case 'text':
        return <span key={key}>{renderText(n.v, key)}</span>;
      case 'para':
        return <span key={key}>{render(n.c, guildId, key + '.')}</span>;
      case 'b':
        return <strong key={key} className="font-semibold">{render(n.c, guildId, key + '.')}</strong>;
      case 'i':
        return <em key={key}>{render(n.c, guildId, key + '.')}</em>;
      case 'u':
        return <u key={key}>{render(n.c, guildId, key + '.')}</u>;
      case 's':
        return <s key={key}>{render(n.c, guildId, key + '.')}</s>;
      case 'spoiler':
        return <Spoiler key={key}>{render(n.c, guildId, key + '.')}</Spoiler>;
      case 'code':
        return <code key={key}>{n.v}</code>;
      case 'codeblock':
        return (
          <pre key={key} data-lang={n.lang || undefined}>
            <code>{n.v}</code>
          </pre>
        );
      case 'quote':
        return <blockquote key={key}>{render(n.c, guildId, key + '.')}</blockquote>;
      case 'h1':
        return <h1 key={key}>{render(n.c, guildId, key + '.')}</h1>;
      case 'h2':
        return <h2 key={key}>{render(n.c, guildId, key + '.')}</h2>;
      case 'h3':
        return <h3 key={key}>{render(n.c, guildId, key + '.')}</h3>;
      case 'subtext':
        return (
          <div key={key} className="subtext">
            {render(n.c, guildId, key + '.')}
          </div>
        );
      case 'list': {
        const items = n.items.map((it, j) => <li key={j}>{render(it, guildId, `${key}.${j}.`)}</li>);
        return n.ordered ? (
          <ol key={key} start={n.start}>
            {items}
          </ol>
        ) : (
          <ul key={key}>{items}</ul>
        );
      }
      case 'link':
        return (
          <LinkNode key={key} node={n}>
            {render(n.c, guildId, key + '.')}
          </LinkNode>
        );
      case 'user':
        return <UserMention key={key} id={n.id} guildId={guildId} />;
      case 'role':
        return <RoleMention key={key} id={n.id} guildId={guildId} />;
      case 'channel':
        return <ChannelMention key={key} id={n.id} />;
      case 'everyone':
        return (
          <span key={key} className="mention">
            {n.v}
          </span>
        );
      case 'cemoji':
        return <CustomEmojiImg key={key} id={n.id} name={n.name} animated={n.animated} />;
      case 'uemoji':
        return (
          <span key={key} className="uemoji">
            {n.v}
          </span>
        );
      default:
        return null;
    }
  });
}

export const MessageContent = memo(function MessageContent({
  content,
  guildId,
  className,
  edited,
}: {
  content: string;
  guildId: string | null;
  className?: string;
  edited?: string | null;
}) {
  const nodes = useMemo(() => parseMarkdown(content), [content]);
  const jumbo = useMemo(() => isEmojiOnly(content), [content]);
  return (
    <div className={cn('msg-text text-regolith', jumbo && 'jumbo', className)} dir="auto">
      {render(nodes, guildId)}
      {edited ? (
        <Tooltip label={`Edited ${new Date(edited).toLocaleString()}`}>
          <span className="text-[12.5px] text-shade ml-1 select-none align-baseline">(edited)</span>
        </Tooltip>
      ) : null}
    </div>
  );
});

/** Plain text for reply previews (resolves mentions to names). */
export function plainPreview(content: string, guildId: string | null): string {
  const s = getState();
  return content
    .replace(/<a?:([A-Za-z0-9_]{2,32}):\d{1,20}>/g, ':$1:')
    .replace(/<@!?(\d{1,20})>/g, (_, id) => '@' + displayName(s, id, guildId))
    .replace(/<@&(\d{1,20})>/g, (_, id) => '@' + (guildId ? (s.roles[guildId]?.[id]?.name ?? 'role') : 'role'))
    .replace(/<#(\d{1,20})>/g, (_, id) => '#' + (s.channels[id]?.name ?? 'channel'))
    .replace(/```[\s\S]*?```/g, '[code]')
    .replace(/\|\|[\s\S]*?\|\|/g, '[spoiler]')
    .replace(/\*\*|__|~~|`/g, '')
    .replace(/(^|\s)[*_](\S)/g, '$1$2')
    .replace(/(\S)[*_](?=[\s.,!?;:)]|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
