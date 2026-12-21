import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useStore } from '../../lib/store';
import { openSheet, useUI, type SheetSpec } from '../../lib/ui';
import { MemberList, RecipientList } from '../chat/MemberList';
import { FriendsView } from '../home/FriendsView';
import { useFadeEdges } from './bits';

/** Side panels that slide in from the right edge: friends, and the people in a space or group. */
export function SheetHost() {
  const sheet = useUI((s) => s.sheet);
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]')) openSheet(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);
  if (!sheet) return null;
  return createPortal(<Sheet spec={sheet} />, document.body);
}

function Sheet({ spec }: { spec: SheetSpec }) {
  const close = () => openSheet(null);
  const title = spec.type === 'friends' ? 'Friends' : 'People';
  // the people list fades at the edge only while there's more to scroll that way (Friends does its own)
  const body = useRef<HTMLDivElement>(null);
  useFadeEdges(body, 'y', spec.type);
  return (
    <>
      <div className="fade-in fixed inset-0 z-30 bg-night-0/60 backdrop-blur-[4px]" onClick={close} aria-hidden />
      <section
        role="region"
        aria-label={title}
        className="slide-in-right fixed z-30 top-0 right-0 bottom-0 w-[min(460px,100vw)] flex flex-col bg-night-1 border-l border-white/[0.07] shadow-sheet"
      >
        {spec.type === 'people' ? (
          <header className="flex items-center gap-3 px-5 pt-4 pb-3 shrink-0">
            <h2 className="font-display text-[20px] font-semibold flex-1">{title}</h2>
            <button onClick={close} aria-label="Close" className="press w-9 h-9 rounded-xl text-dust hover:text-regolith hover:bg-white/[0.07] flex items-center justify-center">
              <X size={18} />
            </button>
          </header>
        ) : null}
        <div ref={spec.type === 'friends' ? undefined : body} className={spec.type === 'friends' ? 'flex-1 min-h-0 flex flex-col' : 'flex-1 min-h-0 overflow-y-auto scroll-thin px-5 pb-5'}>
          {spec.type === 'friends' ? <FriendsView onClose={close} /> : <PeopleSheet guildId={spec.guildId} channelId={spec.channelId} />}
        </div>
      </section>
    </>
  );
}

function PeopleSheet({ guildId, channelId }: { guildId: string | null; channelId?: string }) {
  const channel = useStore((s) => (channelId ? s.channels[channelId] : null));
  if (guildId) return <MemberList guildId={guildId} />;
  if (channel) return <RecipientList channel={channel} />;
  return null;
}
