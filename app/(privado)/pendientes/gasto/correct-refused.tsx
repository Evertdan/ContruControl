'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState, useSyncExternalStore } from 'react';
import { Receipts } from '@/components/files/receipts';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { useOffline, useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { LoadingList, Message } from '@/components/ui/states';
import { checkExpense, type ExpenseDraft, expenseOf } from '@/core/finance/domain/expense-draft';
import { todayIn } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { type as expense } from '@/lib/offline/expenses';
import { listWaiting, type Pending } from '@/lib/offline/pending';
import { attach, type Prepared } from '@/lib/offline/photos';
import { correct, discard, type Queued } from '@/lib/offline/queue';
import { ExpenseFields, type Project } from '../../finanzas/expense-fields';

type Captured = Queued & { payload: ReturnType<typeof expenseOf> };
const never = () => () => {};
/** The phone keeps this page for any expense, so which one it is comes only from the address. */
const useAskedId = () => useSyncExternalStore(never, () => new URLSearchParams(window.location.search).get('id') ?? '', () => undefined);

/** An expense that the server refused, which only exists in this phone. */
export function CorrectRefused() {
  const id = useAskedId();
  const { store, isUnavailable } = useOffline();
  const projects = useRecords<Project>('project');
  const [found, setFound] = useState<{ id: string; one?: Captured; files: Pending[] }>();
  useEffect(() => {
    if (!store || id === undefined) return;
    listWaiting(store).then(({ items }) => {
      const one = items.find(({ operation }) => operation?.type === expense && operation.payload.id === id && operation.state === 'rejected')?.operation;
      setFound({ id, one: one as Captured | undefined, files: items.filter(({ file }) => file?.owner === id) });
    }, () => setFound({ id, files: [] }));
  }, [store, id]);
  const one = found && found.id === id ? found.one : undefined;
  const isMissing = isUnavailable || (found && found.id === id && !one);
  return (
    <Screen title="Corregir gasto" subtitle={one && `${one.payload.description} · ${formatMxn(BigInt(one.payload.total_cents))}`} back="/pendientes" needs="expense.create" footer={one && projects && <Actions id={one.id} />}>
      {isMissing ? <Message title="Este gasto ya no espera corrección" detail="Puede que ya se haya enviado o descartado." />
        : !one || !projects ? <LoadingList label="Buscando el gasto" />
        : <Correction key={one.id} refused={one} files={found!.files.length} projects={projects} />}
    </Screen>
  );
}

/** Both sizes offer the same: at the foot of the phone and under the form in a desktop. */
function Actions({ id }: { id: string }) {
  const router = useRouter();
  const { store } = useOffline();
  const [state, setState] = useState<'asking' | 'failed'>();
  async function forget() {
    try {
      await discard(store!, id);
      router.replace('/pendientes');
    } catch { setState('failed'); }
  }
  return (
    <>
      <Button variant="secondary" onClick={() => setState('asking')}>Descartar</Button>
      <Button type="submit" form="refused">Volver a enviar</Button>
      <ConfirmDialog open={state !== undefined} title="Descartar gasto" confirm="Descartar" cancel="Volver" onClose={() => setState(undefined)} onConfirm={() => void forget()}>
        <p>Este gasto solo existe en este dispositivo. Si lo descartas, no se puede recuperar.</p>
        {state === 'failed' && <Alert tone="error">No pudimos descartarlo. Intenta de nuevo.</Alert>}
      </ConfirmDialog>
    </>
  );
}

function Correction({ refused, files: kept, projects }: { refused: Captured; files: number; projects: Project[] }) {
  const router = useRouter();
  const { organization: { role } } = useMember();
  const { store, syncNow } = useOffline();
  const { payload } = refused;
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [draft, setDraft] = useState<ExpenseDraft>({
    total: formatMxn(BigInt(payload.total_cents)).slice(1), category: payload.category, payment_method: payload.payment_method, description: payload.description, occurred_on: payload.occurred_on,
    project_id: payload.project_id ?? '', budget_category_id: payload.budget_category_id ?? '', has_invoice: payload.has_invoice,
  });
  const [files, setFiles] = useState<Prepared[]>([]);
  const [errors, setErrors] = useState<ReturnType<typeof checkExpense>>({});
  const [hasFailed, setHasFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const needsProject = permissions['expense.create'][role] !== 'organization';
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !store) return;
    const wrong = checkExpense(draft, today, needsProject);
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    setBusy(true);
    setHasFailed(false);
    try {
      // First the receipts: they wait for their expense, which still has not arrived.
      if (files.length > 0) await attach(store, payload.id, files);
      setFiles([]);
      await correct(store, refused.id, expenseOf(payload.id, draft));
    } catch {
      setHasFailed(true);
      return setBusy(false);
    }
    syncNow();
    router.replace('/pendientes');
  }
  return (
    <form id="refused" className="cc-form" onSubmit={submit} noValidate>
      <Alert tone="error">{refused.error?.message ?? 'El servidor no lo aceptó.'}</Alert>
      {hasFailed && <Alert tone="error">No pudimos guardar el cambio en este dispositivo. Libera espacio e intenta de nuevo.</Alert>}
      <ExpenseFields draft={draft} errors={errors} today={today} projects={projects} needsProject={needsProject} onChange={(part) => { setDraft((one) => ({ ...one, ...part })); setErrors({}); }} />
      {kept > 0 && <p className="cc-note">Ya tiene {kept === 1 ? 'un comprobante' : `${kept} comprobantes`} en este dispositivo. Se suben con el gasto.</p>}
      <Receipts files={files} disabled={busy} onChange={setFiles} />
      <div className="cc-only-desktop"><div className="cc-row"><Actions id={refused.id} /></div></div>
    </form>
  );
}
