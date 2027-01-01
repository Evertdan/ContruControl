const day = 86_400_000;
export type Step = 'asked' | 'week' | 'last';
type Moments = { /** When the 30 days end. */ closesAt: number; /** When each notice that is still open went out. */ weekAt: number | null; lastAt: number | null; now: number };

/** The notices go out 7 days and 1 day before. One that goes out late moves the erasing, so each keeps its full lead. */
export function scheduleOf({ closesAt, weekAt, lastAt, now }: Moments): { step: Step; erasesAt: number; isDue: boolean } {
  if (lastAt !== null) {
    const erasesAt = Math.max(closesAt, lastAt + day);
    return { step: 'last', erasesAt, isDue: now >= erasesAt };
  }
  const erasesAt = Math.max(closesAt, (weekAt ?? now) + 7 * day);
  if (weekAt !== null && now >= erasesAt - day) return { step: 'last', erasesAt: Math.max(erasesAt, now + day), isDue: false };
  return { step: weekAt !== null || now >= closesAt - 7 * day ? 'week' : 'asked', erasesAt, isDue: false };
}
