'use client';
import { useMember } from '@/components/navigation/member';
import { useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { SelectField, TextField } from '@/components/ui/field';
import { expenseCategories, paymentMethods } from '@/core/finance/domain/expense';
import type { ExpenseDraft } from '@/core/finance/domain/expense-draft';
import { recoversVat } from '@/core/shared/cost-vat';
import { centsOf, formatMxn, splitTaxIncluded } from '@/core/shared/money';

export type Project = { id: string; name: string; status: 'active' | 'suspended' | 'completed' | 'cancelled' };
type Budget = { id: string; categories: { id: string; name: string }[] };
const stopped = { active: '', suspended: ' (suspendida)', completed: ' (terminada)', cancelled: ' (cancelada)' };

type Props = {
  draft: ExpenseDraft; errors: Partial<Record<keyof ExpenseDraft, string>>; today: string; projects: Project[]; needsProject: boolean; /** Who will have to approve it. */ notice?: string | false; /** A corrected one always waits, also for an Admin. */ isCorrection?: boolean;
  onChange: (part: Partial<ExpenseDraft>) => void;
};
/** The data of an expense, to capture it or to correct it. */
export function ExpenseFields({ draft, errors, today, projects, needsProject, notice, isCorrection, onChange: change }: Props) {
  const { organization: { role } } = useMember();
  const [company] = useRecords<{ tax_rate: string }>('company') ?? [];
  const budgets = useRecords<Budget>('budget');
  const total = centsOf(draft.total) ?? 0;
  const tax = company && total > 0 ? splitTaxIncluded(BigInt(total), company.tax_rate).tax : undefined;
  // The server decides it with the same limit when the expense is approved.
  const isFuel = draft.category === 'fuel';
  const losesTax = draft.has_invoice && total > 0 && !recoversVat({ tax_kind: 'general', has_invoice: true, payment_method: draft.payment_method, total_cents: total, is_fuel: isFuel });
  const lines = budgets?.find(({ id: project }) => project === draft.project_id)?.categories ?? [];
  const text = (name: 'total' | 'description' | 'occurred_on') => ({ value: draft[name], error: errors[name], onChange: (event: { target: { value: string } }) => change({ [name]: event.target.value }) });
  const choice = (name: 'project_id' | 'payment_method' | 'budget_category_id') => ({ value: draft[name], error: errors[name], onChange: (event: { target: { value: string } }) => change({ [name]: event.target.value, ...(name === 'project_id' && { budget_category_id: '' }) }) });
  return (
    <>
      <TextField label="¿Cuánto pagaste?" inputMode="decimal" autoComplete="off" hint="El total, con IVA." {...text('total')} />
      {notice && <Alert tone="warning">{notice}</Alert>}
      {role === 'admin' && !isCorrection && <Alert tone="info">Como administrador, queda aprobado al guardar.</Alert>}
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
        <SelectField label="Forma de pago" hint={losesTax ? `${isFuel ? 'Combustible' : 'Más de $2,000'} en efectivo: el IVA no se recupera y se suma al costo.` : undefined} {...choice('payment_method')}>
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
    </>
  );
}
