'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { Receipts } from '@/components/files/receipts';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { useOffline, useOwnExpenses, useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { LoadingList, Message, StatePanel } from '@/components/ui/states';
import { expenseCategories, paymentMethods } from '@/core/finance/domain/expense';
import { approvalNotice, checkExpense, type ExpenseDraft, expenseOf } from '@/core/finance/domain/expense-draft';
import { todayIn } from '@/core/shared/dates';
import { centsOf, formatMxn, splitTaxIncluded } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { spentThatDay, type } from '@/lib/offline/expenses';
import type { Prepared } from '@/lib/offline/photos';
import { capture } from '@/lib/offline/queue';
import { keepLastUsed, lastUsed } from '../last-used';

type Project = { id: string; name: string; status: 'active' | 'suspended' | 'completed' | 'cancelled' };
type Budget = { id: string; categories: { id: string; name: string }[] };
type Company = { tax_rate: string; auto_approve_limit_cents: number; manager_approve_limit_cents: number };
const stopped = { active: '', suspended: ' (suspendida)', completed: ' (terminada)', cancelled: ' (cancelada)' };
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
  const budgets = useRecords<Budget>('budget');
  const own = useOwnExpenses();
  const [today] = useState(thisDay);
  const [draft, setDraft] = useState<ExpenseDraft>(() => {
    const last = lastUsed(userId, organizationId, today);
    const active = projects.filter(({ status }) => status === 'active');
    const project_id = projects.some(({ id }) => id === last.project_id) ? last.project_id : active.length === 1 ? active[0]!.id : '';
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
  const tax = company && total > 0 ? splitTaxIncluded(BigInt(total), company.tax_rate).tax : undefined;
  const lines = budgets?.find(({ id: project }) => project === draft.project_id)?.categories ?? [];
  const text = (name: 'total' | 'description' | 'occurred_on') => ({ value: draft[name], error: errors[name], onChange: (event: { target: { value: string } }) => change({ [name]: event.target.value }) });
  const choice = (name: 'project_id' | 'payment_method' | 'budget_category_id') => ({ value: draft[name], error: errors[name], onChange: (event: { target: { value: string } }) => change({ [name]: event.target.value, ...(name === 'project_id' && { budget_category_id: '' }) }) });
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
      <TextField label="¿Cuánto pagaste?" inputMode="decimal" autoComplete="off" hint="El total, con IVA." {...text('total')} />
      {notice && <Alert tone="warning">{notice}</Alert>}
      {role === 'admin' && <Alert tone="info">Como administrador, queda aprobado al guardar.</Alert>}
      <fieldset className="cc-choices" aria-describedby={errors.category && 'no-category'}>
        <legend>Categoría</legend>
        <div className="cc-options">
          {Object.entries(expenseCategories).map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="category" checked={draft.category === value} onChange={() => change({ category: value })} />{label}</label>)}
        </div>
        {errors.category && <p id="no-category" className="cc-field__error" role="alert">{errors.category}</p>}
      </fieldset>
      <div className="cc-row">
        <SelectField label="Obra" {...choice('project_id')}>
          <option value="">{needsProject ? 'Elige una obra' : 'Sin obra'}</option>
          {projects.toSorted((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || a.name.localeCompare(b.name, 'es-MX')).map((one) => <option key={one.id} value={one.id}>{one.name}{stopped[one.status]}</option>)}
        </SelectField>
        <SelectField label="Forma de pago" {...choice('payment_method')}>
          {Object.entries(paymentMethods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
      </div>
      <TextField label="Descripción" maxLength={500} {...text('description')} />
      <div className="cc-row">
        <SelectField label="¿Tienes factura?" value={draft.has_invoice ? 'yes' : 'no'} onChange={(event) => change({ has_invoice: event.target.value === 'yes' })}>
          <option value="no">No</option>
          <option value="yes">{tax === undefined ? 'Sí' : `Sí, IVA ${formatMxn(tax)}`}</option>
        </SelectField>
        <TextField label="Fecha" type="date" max={today} {...text('occurred_on')} />
      </div>
      {lines.length > 0 && (
        <SelectField label="Partida (opcional)" {...choice('budget_category_id')}>
          <option value="">Sin partida</option>
          {lines.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
      )}
      <Receipts files={files} disabled={busy} onChange={setFiles} />
      <Button type="submit" busy={busy} className="cc-desktop-action">Guardar gasto</Button>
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
      <Button onClick={onAnother}>Registrar otro gasto</Button>
      <Link className="cc-btn cc-btn--secondary" href="/finanzas">Ver mis gastos</Link>
    </StatePanel>
  );
}
