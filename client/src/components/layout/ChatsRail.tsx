import { useRef } from 'react';
import { PanelLeftClose, SquarePen } from 'lucide-react';
import { setPrefs } from '../../lib/prefs';
import { openModal } from '../../lib/ui';
import { IconButton } from '../ui';
import { ChatList, useChatCounts } from './ChatList';
import { useFadeEdges } from './bits';

/**
 * Wide windows: the same "All chats" list as home stays on the left of an open chat, so the next
 * one is a click away instead of a trip back home. It's home's list, straight on the sky with
 * faces and last words, and it stays put (and scrolled) while you move between chats.
 */
export function ChatsRail({ activeId }: { activeId: string | null }) {
  const counts = useChatCounts();
  const list = useRef<HTMLDivElement>(null);
  useFadeEdges(list, 'y');
  return (
    <aside className="chats-rail" aria-labelledby="rail-chats">
      <div className="h-[54px] shrink-0 flex items-center pl-6 pr-3">
        <h2 id="rail-chats" className="font-display text-[24px] leading-none">
          All chats
        </h2>
        {counts.unread ? <span className="ml-2.5 text-[12px] text-shade">{counts.unread} unread</span> : null}
        <div className="ml-auto flex">
          <IconButton label="New chat" onClick={() => openModal({ type: 'newDm' })} tooltipSide="bottom">
            <SquarePen size={18} />
          </IconButton>
          <IconButton label="Hide all chats" onClick={() => setPrefs({ showChats: false })} tooltipSide="bottom">
            <PanelLeftClose size={19} />
          </IconButton>
        </div>
      </div>
      <div ref={list} className="chats-rail-list home-chats-scroll scroll-thin">
        <ChatList activeId={activeId} cutout="var(--color-night-1)" />
      </div>
    </aside>
  );
}
