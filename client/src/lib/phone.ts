import { useEffect, useState } from 'react';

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

/** Wide enough for the one panel beside an open chat. */
export function useIsWide(): boolean {
  return useQuery('(min-width: 1180px)');
}
