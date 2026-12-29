'use client';
import { useEffect, useState } from 'react';

const changed = 'contrucontrol:notices-read';
/** Tells the bell of this tab how many are left. */
export const tellUnread = (count: number) => { window.dispatchEvent(new CustomEvent(changed, { detail: count })); };

/** How many notices this person has not read. A failure shows no number: the bell still opens them. */
export function useUnread(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    const read = async () => {
      const answer = await fetch('/api/notifications?limit=1', { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      return answer.ok ? Number((await answer.json()).unread) || 0 : 0;
    };
    read().then((one) => { if (isCurrent) setCount(one); }, () => {});
    const follow = (event: Event) => { isCurrent = false; setCount((event as CustomEvent<number>).detail); };
    window.addEventListener(changed, follow);
    return () => { isCurrent = false; window.removeEventListener(changed, follow); };
  }, []);
  return count;
}
