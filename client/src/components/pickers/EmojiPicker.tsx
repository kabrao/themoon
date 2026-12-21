import { useEffect, useMemo, useRef, useState } from 'react';
import { Apple, Car, Clock, Flag, Hand, Heart, Lightbulb, PartyPopper, Search, Smile, TreePine } from 'lucide-react';
import { loadEmoji, searchEmoji, withSkin, type EmojiEntry, type EmojiGroup } from '../../lib/emoji';
import { cn } from '../../lib/format';
import { pushRecentEmoji, setPrefs, usePrefs } from '../../lib/prefs';
import { jsonEq, useStore } from '../../lib/store';
import { customEmojiToken, emojiUrl, parseCustomEmoji } from '../../lib/urls';
import { GuildIcon } from '../Avatar';
import { EmptyState } from '../chat/EmptyState';
import { Popover, Spinner } from '../ui';
import { lastPointerWasTouch } from '../ui/ActionSheet';

const GROUP_ICONS = [Smile, Hand, TreePine, Apple, Car, PartyPopper, Lightbulb, Heart, Flag];
const SKIN = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];

interface Item {
  key: string;
  value: string; // unicode or custom token
  label: string;
  img?: string;
}

export function EmojiPicker({ onPick, guildId }: { onPick: (emoji: string) => void; guildId: string | null }) {
  const [groups, setGroups] = useState<EmojiGroup[] | null>(null);
  const [q, setQ] = useState('');
  const [hover, setHover] = useState<Item | null>(null);
  const tone = usePrefs((p) => p.skinTone);
  const recent = usePrefs((p) => p.recentEmoji);
  const scroller = useRef<HTMLDivElement>(null);
  const guildList = useStore(
    (s) => {
      const ids = s.guildOrder.filter((id) => Object.keys(s.emojis[id] ?? {}).length);
      if (guildId && ids.includes(guildId)) ids.splice(ids.indexOf(guildId), 1), ids.unshift(guildId);
      return ids.map((id) => ({ guild: s.guilds[id], emojis: Object.values(s.emojis[id] ?? {}).sort((a, b) => a.name.localeCompare(b.name)) }));
    },
    jsonEq,
  );

  useEffect(() => {
    let alive = true;
    loadEmoji().then((g) => alive && setGroups(g), () => {});
    return () => {
      alive = false;
    };
  }, []);

  const pick = (it: Item) => {
    pushRecentEmoji(it.value);
    onPick(it.value);
  };

  const uni = (e: EmojiEntry): Item => {
    const u = withSkin(e, tone);
    return { key: u, value: u, label: `:${e.sc[0] ?? e.n.replace(/\s+/g, '_')}:` };
  };

  const customItems = useMemo(
    () =>
      guildList.map((g) => ({
        guild: g.guild,
        items: g.emojis.map((e) => ({ key: e.id, value: customEmojiToken(e), label: `:${e.name}:`, img: emojiUrl(e.id, e.animated) })),
      })),
    [guildList],
  );

  const recentItems: Item[] = useMemo(() => {
    const out: Item[] = [];
    for (const r of recent) {
      const c = parseCustomEmoji(r);
      if (c) {
        if (customItems.some((g) => g.items.some((i) => i.key === c.id))) out.push({ key: c.id, value: r, label: `:${c.name}:`, img: emojiUrl(c.id, c.animated) });
      } else out.push({ key: r, value: r, label: r });
    }
    return out.slice(0, 24);
  }, [recent, customItems]);

  const searchResults: Item[] | null = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return null;
    const custom = customItems.flatMap((g) => g.items).filter((i) => i.label.toLowerCase().includes(query));
    return [...custom, ...searchEmoji(query, 80).map(uni)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, customItems, groups, tone]);

  const jump = (id: string) => scroller.current?.querySelector(`[data-section="${id}"]`)?.scrollIntoView({ block: 'start' });

  const grid = (items: Item[]) => (
    <div className="grid grid-cols-8 gap-0.5 px-2">
      {items.map((it) => (
        <button
          key={it.key}
          onClick={() => pick(it)}
          onMouseEnter={() => setHover(it)}
          aria-label={it.label}
          className="w-10 h-10 rounded-md flex items-center justify-center hover:bg-night-4 text-[26px] leading-none"
        >
          {it.img ? <img draggable={false} src={it.img} alt="" className="w-7 h-7 object-contain" loading="lazy" /> : it.value}
        </button>
      ))}
    </div>
  );

  return (
    <div className="w-[400px] max-w-[calc(100vw-16px)] h-[450px] max-h-[70vh] flex flex-col rounded-xl bg-night-1 border border-white/8 shadow-[0_16px_50px_rgba(0,0,0,0.55)] overflow-hidden">
      <div className="p-2.5 flex gap-2 border-b border-white/5">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-shade" />
          <input
            // on a touch screen the keyboard would cover half the emoji; tap the box to search
            autoFocus={!lastPointerWasTouch()}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              // Enter picks the first match, like typing :name: in the message box.
              if (e.key === 'Enter' && searchResults?.length) {
                e.preventDefault();
                pick(searchResults[0]);
              }
            }}
            placeholder="Find an emoji"
            className="w-full h-9 pl-8 pr-2 rounded-md bg-night-0 text-sm outline-none ring-1 ring-transparent focus:ring-moon/60 placeholder:text-shade"
          />
        </div>
        <button
          className="w-9 h-9 rounded-md hover:bg-night-4 text-xl"
          aria-label="Skin tone"
          title="Skin tone"
          onClick={() => setPrefs({ skinTone: (tone + 1) % 6 })}
        >
          {SKIN[tone]}
        </button>
      </div>
      <div className="flex-1 flex min-h-0">
        <div className="w-12 shrink-0 bg-night-0/60 flex flex-col items-center gap-1 py-2 overflow-y-auto scroll-none">
          {recentItems.length ? (
            <button className="w-8 h-8 rounded-md text-shade hover:text-regolith hover:bg-night-4 flex items-center justify-center" aria-label="Recent" onClick={() => jump('recent')}>
              <Clock size={18} />
            </button>
          ) : null}
          {customItems.map((g) => (
            <button key={g.guild.id} className="rounded-full" aria-label={g.guild.name} onClick={() => jump('g' + g.guild.id)}>
              <GuildIcon guild={g.guild} size={30} />
            </button>
          ))}
          {groups?.map((g, i) => {
            const Icon = GROUP_ICONS[i] ?? Smile;
            return (
              <button key={g.name} className="w-8 h-8 rounded-md text-shade hover:text-regolith hover:bg-night-4 flex items-center justify-center" aria-label={g.name} onClick={() => jump('u' + i)}>
                <Icon size={18} />
              </button>
            );
          })}
        </div>
        <div ref={scroller} className="flex-1 overflow-y-auto scroll-thin pb-2">
          {!groups ? (
            <div className="flex justify-center py-10 text-shade">
              <Spinner />
            </div>
          ) : searchResults ? (
            searchResults.length ? (
              <div className="pt-2">{grid(searchResults)}</div>
            ) : (
              <EmptyState title="No emoji found" size={36}>
                Nothing matches “{q}”. Try a shorter word, like “happy” or “cat”.
              </EmptyState>
            )
          ) : (
            <>
              {recentItems.length ? (
                <section data-section="recent">
                  <h3 className="px-3 pt-3 pb-1.5 text-xs font-medium text-shade">Recently used</h3>
                  {grid(recentItems)}
                </section>
              ) : null}
              {customItems.map((g) => (
                <section key={g.guild.id} data-section={'g' + g.guild.id}>
                  <h3 className="px-3 pt-3 pb-1.5 text-xs font-medium text-shade truncate">{g.guild.name}</h3>
                  {grid(g.items)}
                </section>
              ))}
              {groups.map((g, i) => (
                <section key={g.name} data-section={'u' + i}>
                  <h3 className="px-3 pt-3 pb-1.5 text-xs font-medium text-shade">{g.name}</h3>
                  {grid(g.emojis.map(uni))}
                </section>
              ))}
            </>
          )}
        </div>
      </div>
      <div className="h-11 shrink-0 border-t border-white/5 px-3 flex items-center gap-2 text-sm text-dust">
        {hover ? (
          <>
            {hover.img ? <img draggable={false} src={hover.img} alt="" className="w-6 h-6 object-contain" /> : <span className="text-xl">{hover.value}</span>}
            <span className={cn('truncate', !hover.img && hover.label === hover.value && 'hidden')}>{hover.label}</span>
          </>
        ) : (
          <span className="text-shade">Pick an emoji</span>
        )}
      </div>
    </div>
  );
}

export function EmojiPickerPopover({
  anchor,
  onClose,
  onPick,
  guildId,
  side = 'top',
  align = 'end',
}: {
  anchor: DOMRect | { left: number; top: number; right: number; bottom: number };
  onClose: () => void;
  onPick: (e: string) => void;
  guildId: string | null;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'end' | 'center';
}) {
  return (
    <Popover anchor={anchor} onClose={onClose} side={side} align={align}>
      <EmojiPicker onPick={onPick} guildId={guildId} />
    </Popover>
  );
}
