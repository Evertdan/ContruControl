'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import { AddLine } from '../add-line';
import { adjustment, type Category, money, plainMoney, type Report } from '../line';

type Row = Category & { spent_cents: number; committed_cents: number };

/** Every line at once, with one reason. Each one is saved on its own: what was already saved stays. */
export function EditBudget({ id }: { id: string }) {
  const router = useRouter();
  const lines = useLoad<{ data: Category[] }>(`/api/projects/${id}/budget-categories`);
  const report = useLoad<Report>(`/api/projects/${id}/budget-report`);
  const { busy, problem, send } = useSend();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [failed, setFailed] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const rows = lines.data && report.data && lines.data.data.map((line): Row => {
    const known = report.data!.lines.find((one) => one.id === line.id);
    return { ...line, spent_cents: known?.spent_cents ?? 0, committed_cents: known?.committed_cents ?? 0 };
  });
  const budgetOf = (row: Row) => centsOf(typed[row.id] ?? '') ?? row.budget_cents;
  const availableOf = (row: Row) => budgetOf(row) - row.spent_cents - row.committed_cents;
  const total = (of: (row: Row) => number) => money((rows ?? []).reduce((sum, row) => sum + of(row), 0));
  const changed = (rows ?? []).filter((row) => typed[row.id] !== undefined && centsOf(typed[row.id]!) !== row.budget_cents);
  const back = `/proyectos/${id}/presupuesto`;
  function reload() {
    lines.reload();
    report.reload();
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setFailed(undefined);
    for (const row of changed) {
      if (await send('PATCH', `/api/projects/${id}/budget-categories/${row.id}`, adjustment(row, typed[row.id]!, reason))) continue;
      setFailed(row.id);
      setIsSaving(false);
      return reload();
    }
    router.push(back);
  }
  const status = lines.status === 200 ? report.status : lines.status;
  const wrong = changed.find((row) => row.id === failed);
  const actions = (
    <>
      <Link className="cc-btn cc-btn--secondary" href={back}>Cancelar</Link>
      {rows && rows.length > 0 && <Button type="submit" form="budget" busy={isSaving || busy} disabled={changed.length === 0}><Icon name="check" />Guardar cambios</Button>}
    </>
  );
  return (
    <Screen title="Editar presupuesto" subtitle={report.data && `${report.data.project.name} · sin el IVA que se recupera`} back={back} needs="budget.update" action={actions} footer={rows && rows.length > 0 && <Button type="submit" form="budget" busy={isSaving} disabled={changed.length === 0}>Guardar cambios</Button>}>
      {status === undefined && <LoadingList label="Cargando las partidas" />}
      {status === 404 && <Message title="No encontramos esta obra" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !rows && <LoadProblem status={status} title="No pudimos cargar las partidas" onRetry={reload} />}
      {rows && (
        <form id="budget" className="cc-stack" onSubmit={submit} noValidate>
          <Alert tone="info">Se guarda quién cambió cada importe y el valor anterior.</Alert>
          {problem && <Alert tone="error">{wrong && `${wrong.name}: `}{problem.message}</Alert>}
          <section className="cc-card cc-section cc-results" aria-labelledby="lines">
            <div className="cc-split"><h2 id="lines">Partidas</h2><Button variant="secondary" disabled={isSaving} onClick={() => setIsAdding(true)}>Agregar partida</Button></div>
            <DataTable
              caption="Partidas del presupuesto" rows={rows} rowKey={({ id: line }) => line} empty={<Message title="Aún no hay partidas" detail="Agrega la primera para capturar su presupuesto." />}
              columns={[
                { key: 'name', header: 'Partida', total: 'Total', cell: ({ name }) => name },
                { key: 'budget', header: 'Presupuestado', total: total(budgetOf), cell: (row) => {
                  const error = row.id === failed ? problem?.fields.budget_cents : undefined;
                  return (
                    <div>
                      <input className="cc-control" aria-label={`Presupuesto de ${row.name}`} aria-invalid={Boolean(error)} aria-describedby={error && `${row.id}-error`} inputMode="decimal" value={typed[row.id] ?? plainMoney(row.budget_cents)} onChange={(event) => setTyped((all) => ({ ...all, [row.id]: event.target.value }))} />
                      {changed.includes(row) && <p className="cc-note">Ahora: {money(row.budget_cents)}</p>}
                      {error && <p id={`${row.id}-error`} className="cc-field__error">{error}</p>}
                    </div>
                  );
                } },
                { key: 'spent', header: 'Ejercido', numeric: true, total: total((row) => row.spent_cents), cell: (row) => money(row.spent_cents) },
                { key: 'available', header: 'Disponible', numeric: true, total: total(availableOf), cell: (row) => <span className={availableOf(row) < 0 ? 'cc-negative' : undefined}>{money(availableOf(row))}</span> },
              ]}
            />
          </section>
          {rows.some((row) => row.committed_cents > 0) && <p className="cc-note">El disponible ya descuenta {total((row) => row.committed_cents)} comprometidos en pedidos.</p>}
          {rows.length > 0 && <TextField label="Motivo del cambio" maxLength={500} value={reason} error={problem?.fields.reason} onChange={(event) => setReason(event.target.value)} />}
        </form>
      )}
      {isAdding && <AddLine project={id} onClose={() => setIsAdding(false)} onDone={() => { setIsAdding(false); reload(); }} />}
    </Screen>
  );
}
