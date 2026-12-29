'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { Receipts } from '@/components/files/receipts';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { useOffline, useOwnExpenses, useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, Message, StatePanel } from '@/components/ui/states';
import { approvalNotice, checkExpense, type ExpenseDraft, expenseOf } from '@/core/finance/domain/expense-draft';
import { todayIn } from '@/core/shared/dates';
import { centsOf } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { spentThatDay, type } from '@/lib/offline/expenses';
import type { Prepared } from '@/lib/offline/photos';
import { capture } from '@/lib/offline/queue';
import { ExpenseFields, type Project } from '../expense-fields';
import { useAskedId } from '@/components/use-asked-id';
import { keepLastUsed, lastUsed } from '../last-used';

type Company = { auto_approve_limit_cents: number; manager_approve_limit_cents: number };
const thisDay = () => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date());

/** With what this phone downloaded, so it opens the same with and without a signal. */
export function NewExpense() {
  const { store, state, isUnavailable } = useOffline();
  const projects = useRecords<Project>('project');
  const [saved, setSaved] = useState<string>();
  // The first time on this phone, the projects are still arriving.
  const isReady = store && projects && (projects.length > 0 || (state !== undefined && state !== 'syncing'));
  return (
    <Screen title="Registrar gasto" back="/finanzas" needs="expense.create" footer={isReady && !saved && <Button type="submit" form="expense">Guardar gasto</Button>}>
      {isUnavailable ? <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />
        : !isReady ? <LoadingList label="Preparando la captura" />
        : saved ? <Done id={saved} onAnother={() => setSaved(undefined)} />
        : <ExpenseForm projects={projects} onSaved={setSaved} />}
    </Screen>
  );
}

function ExpenseForm({ projects, onSaved }: { projects: Project[]; onSaved: (id: string) => void }) {
  const { userId, organization: { id: organizationId, role, limits: known } } = useMember();
  const { store, syncNow } = useOffline();
  const [company] = useRecords<Company>('company') ?? [];
  const own = useOwnExpenses();
  const [today] = useState(thisDay);
  const asked = useAskedId('obra');
  const [draft, setDraft] = useState<ExpenseDraft>(() => {
    const last = lastUsed(userId, organizationId, today);
    const active = projects.filter(({ status }) => status === 'active');
    // The project that it was opened from goes before the last one that was used.
    const known = [asked, last.project_id].find((one) => projects.some(({ id }) => id === one));
    const project_id = known !== undefined ? known : active.length === 1 ? active[0]!.id : '';
    return { ...last, project_id, total: '', category: '', description: '', budget_category_id: '', has_invoice: false };
  });
  const [id] = useState(() => crypto.randomUUID());
  const [files, setFiles] = useState<Prepared[]>([]);
  const [errors, setErrors] = useState<ReturnType<typeof checkExpense>>({});
  const [failure, setFailure] = useState(false);
  const [busy, setBusy] = useState(false);
  const needsProject = permissions['expense.create'][role] !== 'organization';
  const change = (part: Partial<ExpenseDraft>) => { setDraft((one) => ({ ...one, ...part })); setErrors((one) => Object.fromEntries(Object.entries(one).filter(([name]) => !(name in part)))); };
  const total = centsOf(draft.total) ?? 0;
  const notice = total > 0 && approvalNotice({ role, total, before: spentThatDay(own ?? [], draft.project_id || null, draft.occurred_on), hasProject: Boolean(draft.project_id), limits: company ?? known });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !store) return;
    const wrong = checkExpense(draft, thisDay(), needsProject);
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    setBusy(true);
    setFailure(false);
    try {
      await capture(store, type, expenseOf(id, draft), [], files);
    } catch {
      setFailure(true);
      return setBusy(false);
    }
    keepLastUsed(userId, organizationId, today, draft);
    syncNow();
    onSaved(id);
  }
  return (
    <form id="expense" className="cc-form" onSubmit={submit} noValidate>
      {failure && <Alert tone="error">No pudimos guardar el gasto en este dispositivo. Libera espacio e intenta de nuevo.</Alert>}
      <ExpenseFields draft={draft} errors={errors} today={today} projects={projects} needsProject={needsProject} notice={notice} onChange={change} />
      <Receipts files={files} disabled={busy} onChange={setFiles} />
      <div className="cc-only-desktop">
        <div className="cc-row">
          <Link className="cc-btn cc-btn--secondary" href="/finanzas">Cancelar</Link>
          <Button type="submit" busy={busy}>Guardar gasto</Button>
        </div>
      </div>
    </form>
  );
}

/** It is safe in the phone from the first moment. Here it is seen arriving to the server. */
function Done({ id, onAnother }: { id: string; onAnother: () => void }) {
  const one = useOwnExpenses()?.find((expense) => expense.id === id);
  const isRefused = one?.status === 'refused';
  const hasArrived = one && one.status !== 'waiting' && !isRefused;
  return (
    <StatePanel icon={isRefused ? 'warning' : hasArrived ? 'check' : 'cloud'} title={isRefused ? 'El servidor no aceptó este gasto' : hasArrived ? 'Gasto registrado' : 'Guardado en este dispositivo'}
      detail={isRefused ? `${one.problem} Sigue guardado en este dispositivo.` : one?.status === 'pending' ? `Espera la autorización de ${one.required_approver === 'admin' ? 'un administrador' : 'tu gerente'}.` : hasArrived ? 'Ya cuenta en los gastos.' : 'Se enviará en cuanto haya señal. Puedes seguir trabajando.'}>
      {isRefused && <Link className="cc-btn cc-btn--primary" href={`/pendientes/gasto?id=${id}`}>Corregir gasto</Link>}
      <Button variant={isRefused ? 'secondary' : 'primary'} onClick={onAnother}>Registrar otro gasto</Button>
      {!hasArrived && !isRefused && <Link className="cc-btn cc-btn--secondary" href="/pendientes">Ver pendientes</Link>}
      <Link className="cc-btn cc-btn--secondary" href="/finanzas">Ver mis gastos</Link>
    </StatePanel>
  );
}
