import { Headphones, TvMinimalPlay } from 'lucide-react';
import { activityLine } from '../../lib/activity';
import { cn } from '../../lib/format';
import type { Activity } from '../../lib/types';

function ActivityIcon({ a, size }: { a: Activity; size: number }) {
  const Icon = a.kind === 'watching' ? TvMinimalPlay : Headphones;
  return <Icon size={size} className="text-mint shrink-0" aria-hidden />;
}

/** Full sentence, for tooltips and screen readers: "Listening to Blinding Lights by The Weeknd on Spotify" */
export function activitySentence(a: Activity): string {
  return `${activityLine(a)}${a.by ? ` by ${a.by}` : ''} on ${a.source}`;
}

/** One quiet line under a name in lists: a small icon and the song or video. */
export function ActivityLine({ a, className }: { a: Activity; className?: string }) {
  return (
    <span className={cn('flex items-center gap-1 min-w-0 text-dust', className ?? 'text-xs')} title={activitySentence(a)}>
      <ActivityIcon a={a} size={12} />
      <span className="truncate">{a.title}</span>
    </span>
  );
}

/** On a profile: where it plays, the title, and who made it. */
export function ActivityCard({ a }: { a: Activity }) {
  return (
    <div className="mt-3 rounded-card bg-night-0/60 p-3 flex items-start gap-3" aria-label={activitySentence(a)}>
      <span className="mt-0.5 w-8 h-8 rounded-full bg-mint/10 flex items-center justify-center shrink-0">
        <ActivityIcon a={a} size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] text-shade">
          {a.kind === 'watching' ? 'Watching on' : 'Listening on'} {a.source}
        </span>
        <span className="block text-sm text-regolith font-medium leading-snug line-clamp-2 break-words">{a.title}</span>
        {a.by ? <span className="block text-xs text-dust truncate mt-0.5">{a.by}</span> : null}
      </span>
    </div>
  );
}
