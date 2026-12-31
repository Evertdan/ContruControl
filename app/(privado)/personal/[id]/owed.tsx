'use client';
import { LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { formatMxn } from '@/core/shared/money';

type Balance = {
  pending_cents: number; earned_cents: number; needs_rest_answer?: true;
  /** Only when it is not all that fits: what paying all those days would take, because the law limits it. */
  deduct_cents?: number;
};
/** Of an advance given on the day that was asked. Nothing while it is registered before 2027. */
type Room = { on_account_room_cents?: number; loan_room_cents?: number };
/** Beside what the unpaid days are worth, while nobody said if the wage includes the rest. */
export const riseNote = (data?: Pick<Balance, 'needs_rest_answer'>) => (data?.needs_rest_answer ? 'Lo ganado puede subir: falta decir si el sueldo incluye el descanso.' : '');
const money = (cents: number) => formatMxn(BigInt(cents));
export const useBalance = (id: string, givenOn?: string) => useLoad<Balance & Room>(`/api/salary-advances?employee_id=${id}&state=open&limit=1${givenOn ? `&given_on=${givenOn}` : ''}`);
/** What would be paid now, or what the worker owes if it is negative. `later` stays for the next pays. */
export function owedOf({ earned_cents, pending_cents, deduct_cents = Math.min(earned_cents, pending_cents) }: Balance): { owed: number; later: number } {
  const net = earned_cents - deduct_cents;
  return net > 0 ? { owed: net, later: pending_cents - deduct_cents } : { owed: earned_cents - pending_cents, later: 0 };
}
export const laterNote = (later: number) => (later > 0 ? `Le quedan ${money(later)} de adelantos para los siguientes pagos.` : '');

/** What the days that nobody has paid are worth, less what was given in advance. Only for who sees the payroll. */
export function Owed({ balance: { status, data, reload } }: { balance: ReturnType<typeof useBalance> }) {
  if (!data) return status === undefined ? null : <LoadProblem status={status} title="No pudimos calcular lo que le debes" onRetry={reload} />;
  const { owed, later } = owedOf(data);
  return (
    <div className="cc-only-phone">
      <section className="cc-card" aria-labelledby="owed">
        <h2 id="owed">Por pagar</h2>
        <dl className="cc-facts">
          <div><dt>Días trabajados sin pagar</dt><dd>{money(data.earned_cents)}</dd></div>
          <div><dt>Adelantos por descontar</dt><dd>{money(data.pending_cents - later)}</dd></div>
          <div className="cc-facts__total"><dt>{owed < 0 ? 'Te debe' : 'Le debes'}</dt><dd>{money(Math.abs(owed))}</dd></div>
        </dl>
        {later > 0 && <p className="cc-note">{laterNote(later)}</p>}
        {data.needs_rest_answer && <p className="cc-note">{riseNote(data)}</p>}
      </section>
    </div>
  );
}

/** The same in one sentence, for who is about to leave. */
export function OwedNote({ id }: { id: string }) {
  const { data } = useBalance(id);
  const { owed, later } = data ? owedOf(data) : { owed: 0, later: 0 };
  return <>{owed !== 0 && <strong>{owed > 0 ? `Le debes ${money(owed)}.` : `Te debe ${money(-owed)} de adelantos.`}</strong>} {later > 0 && `Además debe ${money(later)} de adelantos.`} {riseNote(data)}</>;
}
