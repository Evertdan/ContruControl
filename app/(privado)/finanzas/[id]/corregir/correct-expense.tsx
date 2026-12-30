'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Receipts } from '@/components/files/receipts';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { useOffline, useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { checkExpense, type ExpenseDraft, expenseOf } from '@/core/finance/domain/expense-draft';
import { todayIn } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { attach, type Prepared } from '@/lib/offline/photos';
import { ExpenseFields, type Project } from '../../expense-fields';
import { correctionOf } from '../decide';
import type { Detail } from '../movement-detail';

export function CorrectExpense({ id }: { id: string }) {
  const { userId, organization: { role } } = useMember();
  const { status, data, reload } = useLoad<Detail>(`/api/transactions/${id}`);
  const projects = useRecords<Project>('project');
  const method = data && correctionOf(data, { userId, role });
  return (
    <Screen title="Corregir gasto" subtitle={data?.folio} back={`/finanzas/${id}`} needs="expense.create" footer={method && projects && <Button type="submit" form="correction">Enviar a autorizar</Button>}>
      {(status === undefined || (data && !projects)) && <LoadingList label="Cargando el gasto" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar el gasto" onRetry={reload} />}
      {data && !method && <Message title="Este gasto ya no se puede corregir" detail="Puede que ya esté autorizado, o que lo corrija la persona que lo registró." />}
      {data && method && projects && <Correction key={data.version} expense={data} method={method} projects={projects} onReload={reload} />}
    </Screen>
  );
}

type Props = { expense: Detail; method: 'resubmit' | 'edit'; projects: Project[]; onReload: () => void };
function Correction({ expense, method, projects, onReload }: Props) {
  const router = useRouter();
  const { organization: { role } } = useMember();
  const { store, syncNow } = useOffline();
  const { busy, problem, send } = useSend();
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [draft, setDraft] = useState<ExpenseDraft>({
    total: formatMxn(BigInt(expense.total_cents)).slice(1), category: expense.category, payment_method: expense.payment_method, description: expense.description, occurred_on: expense.occurred_on,
    project_id: expense.project_id ?? '', budget_category_id: expense.budget_category_id ?? '', has_invoice: expense.has_invoice,
  });
  const [files, setFiles] = useState<Prepared[]>([]);
  const [errors, setErrors] = useState<ReturnType<typeof checkExpense>>({});
  const [isFull, setIsFull] = useState(false);
  const needsProject = permissions['expense.create'][role] !== 'organization';
  const fields = problem?.fields as Partial<Record<keyof ExpenseDraft | 'total_cents', string>> | undefined;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const wrong = checkExpense(draft, today, needsProject);
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    // First the receipts, in the phone: they arrive even if the signal is lost in between.
    if (files.length > 0) {
      try {
        if (!store) throw new Error('There is no local base');
        await attach(store, expense.id, files);
        setFiles([]);
        setIsFull(false);
      } catch {
        return setIsFull(true);
      }
    }
    const { id, type: _, ...body } = expenseOf(expense.id, draft);
    // The VAT of the invoice stays while what it depends on does not change.
    const isSameTax = expense.has_invoice && draft.has_invoice && body.total_cents === expense.total_cents;
    const sent = { ...body, ...(isSameTax && { tax_cents: expense.tax_cents }), version: expense.version };
    const saved = await (method === 'resubmit' ? send('POST', `/api/transactions/${id}/resubmit`, sent) : send('PATCH', `/api/transactions/${id}`, sent));
    syncNow();
    if (saved) router.replace(`/finanzas/${id}`);
  }
  return (
    <form id="correction" className="cc-form" onSubmit={submit} noValidate>
      {expense.decision_reason && <Alert tone="error">Motivo: {expense.decision_reason}</Alert>}
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      {isFull && <Alert tone="error">No pudimos guardar el comprobante en este dispositivo. Libera espacio e intenta de nuevo.</Alert>}
      <ExpenseFields isCorrection draft={draft} errors={{ ...fields, ...(fields?.total_cents && { total: fields.total_cents }), ...errors }} today={today} projects={projects} needsProject={needsProject} onChange={(part) => { setDraft((one) => ({ ...one, ...part })); setErrors({}); }} />
      {expense.files.length > 0 && <p className="cc-note">Ya tiene {expense.files.length === 1 ? 'un comprobante' : `${expense.files.length} comprobantes`}. Se conservan los anteriores.</p>}
      <Receipts files={files} disabled={busy} onChange={setFiles} />
      <p className="cc-note">Vuelve a esperar autorización, aunque el importe sea menor.</p>
      <Button type="submit" busy={busy} className="cc-desktop-action">Enviar a autorizar</Button>
    </form>
  );
}
