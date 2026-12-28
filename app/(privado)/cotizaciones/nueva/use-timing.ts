import { useEffect, useRef } from 'react';

type Step = { ms: number; taps: number };
const now = () => performance.now();

/**
 * Counts the time and the taps of each step while a new quote is written, and sends them once, when it is saved.
 * A desktop shows every step at once: there, the step is the one that was touched last.
 */
export function useTiming(at: number, isMeasured: boolean): () => void {
  const steps = useRef<Step[]>([]);
  const place = useRef({ step: at, since: 0, isSent: false });
  useEffect(() => {
    if (!isMeasured) return;
    const one = place.current;
    /** What passed until now is of the step where it was. */
    const move = (step: number) => {
      const spent = (steps.current[one.step] ??= { ms: 0, taps: 0 });
      if (one.since) spent.ms += now() - one.since;
      Object.assign(one, { step, since: document.hidden ? 0 : now() });
    };
    move(at);
    const tap = ({ target }: Event) => {
      const section = target instanceof Element ? target.closest<HTMLElement>('[data-step]') : null;
      move(section ? Number(section.dataset.step) : one.step);
      (steps.current[one.step] ??= { ms: 0, taps: 0 }).taps += 1;
    };
    // The time with the app closed or behind another one does not count.
    const look = () => move(one.step);
    document.addEventListener('pointerdown', tap, true);
    document.addEventListener('visibilitychange', look);
    return () => {
      document.removeEventListener('pointerdown', tap, true);
      document.removeEventListener('visibilitychange', look);
    };
  }, [at, isMeasured]);
  return () => {
    const one = place.current;
    if (!isMeasured || one.isSent) return;
    one.isSent = true;
    const current = steps.current[one.step];
    if (current && one.since) { current.ms += now() - one.since; one.since = now(); }
    const body = { steps: [0, 1, 2, 3].map((step) => ({ seconds: Math.round((steps.current[step]?.ms ?? 0) / 1000), taps: steps.current[step]?.taps ?? 0 })) };
    // Losing a measurement does not matter to who is quoting.
    void fetch('/api/quote-timings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
  };
}
