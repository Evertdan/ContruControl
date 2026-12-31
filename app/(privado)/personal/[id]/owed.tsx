'use client';
import { LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { formatMxn } from '@/core/shared/money';

type Balance = { pending_cents: number; earned_cents: number; needs_rest_answer?: true };
/** Beside what the unpaid days are worth, while nobody said if the wage includes the rest. */
export const riseNote = (data?: Pick<Balance, 'needs_rest_answer'>) => (data?.needs_rest_answer ? 'Lo ganado puede subir: falta decir si el sueldo incluye el descanso.' : '');
const money = (cents: number) => formatMxn(BigInt(cents));
export const useBalance = (id: string) => useLoad<Balance>(`/api/salary-advances?employee_id=${id}&state=open&limit=1`);

/** What the days that nobody has paid are worth, less what was given in advance. Only for who sees the payroll. */
export function Owed({ balance: { status, data, reload } }: { balance: ReturnType<typeof useBalance> }) {
  if (!data) return status === undefined ? null : <LoadProblem status={status} title="No pudimos calcular lo que le debes" onRetry={reload} />;
  const owed = data.earned_cents - data.pending_cents;
  return (
    <div className="cc-only-phone">
      <section className="cc-card" aria-labelledby="owed">
        <h2 id="owed">Por pagar</h2>
        <dl className="cc-facts">
          <div><dt>Días trabajados sin pagar</dt><dd>{money(data.earned_cents)}</dd></div>
          <div><dt>Adelantos por descontar</dt><dd>{money(data.pending_cents)}</dd></div>
          <div className="cc-facts__total"><dt>{owed < 0 ? 'Te debe' : 'Le debes'}</dt><dd>{money(Math.abs(owed))}</dd></div>
        </dl>
        {data.needs_rest_answer && <p className="cc-note">{riseNote(data)}</p>}
      </section>
    </div>
  );
}

/** The same in one sentence, for who is about to leave. */
export function OwedNote({ id }: { id: string }) {
  const { data } = useBalance(id);
  const owed = data ? data.earned_cents - data.pending_cents : 0;
  return <>{owed !== 0 && <strong>{owed > 0 ? `Le debes ${money(owed)}.` : `Te debe ${money(-owed)} de adelantos.`}</strong>} {riseNote(data)}</>;
}
