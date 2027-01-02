'use client';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { takeStart } from '@/components/navigation/ahead';
import { useMember } from '@/components/navigation/member';
import { useOffline } from '@/components/offline/sync';
import type { Matter } from '@/core/notifications/domain/attention';
import type { Postponed } from '../ajustes/plan/subscription';
import { type Dashboard, isStartKept, loadDashboard, type Shown } from '@/lib/offline/dashboard';

export type Span = 'month' | 'quarter' | 'year';
type Flow = { from: string; to: string } & Record<'cash_in_cents' | 'cash_in_count' | 'cash_out_cents' | 'cash_out_count' | 'flow_cents', number>;
type Owed = { total_cents: number; overdue_cents: number; next_due_date: string | null };
export type ActiveProject = { id: string; name: string; client_name: string; money: { estimated_profit_cents: number | null; physical_progress: string | null; financial_progress: string; is_out_of_step: boolean } | null };
/** What the role does not see comes empty, and is not shown as zero. */
export type Home = Dashboard & {
  today: string; money: { current: Flow; previous: Flow; receivable: Owed; payable: Owed } | null; projects: { count: number; latest: ActiveProject[] };
  people: { site: number; office: number; payroll_to_pay_cents: number | null } | null; equipment: Record<'available' | 'in_use' | 'in_transit' | 'rented' | 'in_repair', number> | null;
  attention: { count: number; items: Matter[] }; postponed_charge?: Postponed | null;
};

async function ask(query: Record<string, string>): Promise<Shown<Home> | undefined> {
  const answer = await fetch(`/api/dashboard?${new URLSearchParams(query)}`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  return answer.ok ? { data: await answer.json(), isSaved: false } : undefined;
}

/** The start with the latest data, again when the person comes back to it or the signal returns. `failed` when there is not even an old one. */
export function useDashboard(query: Record<string, string>) {
  const { store, state, isUnavailable } = useOffline();
  const { userId, organization, isOffline } = useMember();
  const asked = String(new URLSearchParams(query));
  const [answer, setAnswer] = useState<{ asked: string; turn: number; shown: Shown<Home> | undefined }>();
  const [turn, setTurn] = useState(0);
  const reload = useCallback(() => setTurn((count) => count + 1), []);
  /** What was asked ahead serves once, for the first time, and only if `/api/me` confirmed who entered. */
  const load = useEffectEvent(() => {
    const first = takeStart<Home>(userId, organization);
    const one = Object.fromEntries(new URLSearchParams(asked));
    return store ? loadDashboard<Home>(store, one, turn === 0 && asked === '' && !isOffline ? first : undefined) : ask(one);
  });
  useEffect(() => {
    if (!store && !isUnavailable) return;
    let isCurrent = true;
    load().catch(() => undefined).then((shown) => { if (isCurrent) setAnswer({ asked, turn, shown }); });
    return () => { isCurrent = false; };
  }, [store, isUnavailable, asked, turn]);
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', look);
    window.addEventListener('online', look);
    return () => { document.removeEventListener('visibilitychange', look); window.removeEventListener('online', look); };
  }, [reload]);
  // The first download of a phone erases the start that arrived before it.
  useEffect(() => {
    if (!store || state !== 'synced' || asked !== '') return;
    let isCurrent = true;
    isStartKept(store).then((isKept) => { if (isCurrent && !isKept) reload(); }, () => {});
    return () => { isCurrent = false; };
  }, [store, state, asked, reload]);
  const known = answer?.asked === asked ? answer : undefined;
  return { shown: known?.shown, failed: Boolean(known && !known.shown), reload, turn, answered: answer?.turn ?? -1 };
}
