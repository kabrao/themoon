import { useEffect, useState } from 'react';
import { usePrefs } from './prefs';

/** Phones (and very narrow windows): under 768px wide, the same line the phone's bars switch at (Tailwind's md). */
const PHONE = '(max-width: 767.98px)';

export function useIsPhone(): boolean {
  const [phone, setPhone] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(PHONE).matches);
  useEffect(() => {
    const mq = matchMedia(PHONE);
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

export function useQuery(q: string): boolean {
  const [on, setOn] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const update = () => setOn(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [q]);
  return on;
}

/** Your chats stay on the left beside an open chat: wide enough, and not hidden by you. */
export function useRailFits(): boolean {
  return useQuery('(min-width: 1100px)');
}
export function useRail(): boolean {
  const fits = useRailFits();
  return usePrefs((p) => p.showChats) && fits;
}

/** Wide enough for the panel about a chat beside it, counting the list of chats if it's showing. */
export function useIsWide(): boolean {
  const alone = useQuery('(min-width: 1180px)');
  const withRail = useQuery('(min-width: 1400px)');
  return useRail() ? withRail : alone;
}
