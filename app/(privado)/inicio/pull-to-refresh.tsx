'use client';
import { useEffect, useEffectEvent, useState } from 'react';
import { useOffline } from '@/components/offline/sync';

const enough = 80;
type Props = { turn: number; /** The last turn that was answered. */ answered: number; onPull: () => void };

/** The app installed on an iPhone has no gesture of its own to reload. */
export function PullToRefresh({ turn, answered, onPull }: Props) {
  const { syncNow } = useOffline();
  const [wanted, setWanted] = useState(0);
  const pulled = useEffectEvent(() => { setWanted(turn + 1); syncNow(); onPull(); });
  useEffect(() => {
    const root = document.documentElement;
    // Android would reload the whole page with the same gesture.
    root.style.overscrollBehaviorY = 'contain';
    let from: Touch | undefined;
    let to: Touch | undefined;
    const start = ({ touches, target }: TouchEvent) => {
      from = touches.length === 1 && window.scrollY <= 0 && !(target as Element).closest('dialog') ? touches[0] : undefined;
      to = from;
    };
    const move = ({ touches }: TouchEvent) => { if (touches.length > 1) from = undefined; to = touches[0]; };
    const end = () => {
      if (from && to && window.scrollY <= 0) {
        const down = to.clientY - from.clientY;
        // Mostly vertical: a pull to the side is for something else.
        if (down >= enough && down > 2 * Math.abs(to.clientX - from.clientX)) pulled();
      }
      from = undefined;
    };
    const cancel = () => { from = undefined; };
    const listeners = { touchstart: start, touchmove: move, touchend: end, touchcancel: cancel } as const;
    for (const [type, listener] of Object.entries(listeners)) document.addEventListener(type, listener as EventListener, { passive: true });
    return () => {
      root.style.overscrollBehaviorY = '';
      for (const [type, listener] of Object.entries(listeners)) document.removeEventListener(type, listener as EventListener);
    };
  }, []);
  return <p role="status" className="cc-note cc-pulled">{answered < wanted && 'Actualizando…'}</p>;
}
