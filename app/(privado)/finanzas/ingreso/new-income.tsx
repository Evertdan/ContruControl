'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { useToday } from '@/components/navigation/today';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { useList } from '@/components/use-list';
import { useSend } from '@/components/use-send';
import { incomeCategories, paymentMethods } from '@/core/finance/domain/expense';
import { centsOf } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import type { TaxKind } from '@/core/shared/tax-kind';

/** Money that came in and that no account was waiting for. */
export function NewIncome() {
  const router = useRouter();
  const today = useToday();
  const needsProject = permissions['income.create'][useMember().organization.role] !== 'organization';
  const { busy, problem, send } = useSend();
  // The same while it is open: a lost answer does not save two.
  const [id] = useState(() => crypto.randomUUID());
  const [project, setProject] = useState('');
  const [wrong, setWrong] = useState<{ total?: string; occurred_on?: string }>({});
  const projects = useList<{ id: string; name: string; tax_kind?: TaxKind }>('/api/projects', { limit: '100' });
  const isExempt = projects.rows?.some((one) => one.id === project && one.tax_kind === 'exempt');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const total_cents = centsOf(text('total')) ?? 0;
    const occurred_on = text('occurred_on');
    const found = { total: total_cents > 0 ? undefined : 'Escribe un monto mayor a cero.', occurred_on: occurred_on ? undefined : 'Elige la fecha.' };
    setWrong(found);
    if (found.total || found.occurred_on) return;
    const body = { id, type: 'income', total_cents, category: text('category'), project_id: text('project_id') || null, description: text('description'), occurred_on, payment_method: text('payment_method'), has_invoice: form.has('has_invoice') };
    if (await send('POST', '/api/transactions', body)) router.push(`/finanzas/${id}`);
  }
  const { fields = {} } = problem ?? {};
  return (
    <Screen title="Registrar ingreso" back="/finanzas" needs="income.create">
      <form className="cc-form" onSubmit={submit} noValidate>
        <Alert tone="info">Si un cliente paga una cuenta que ya existe, regístralo desde <Link href="/finanzas/cobro">Por cobrar</Link> para no anotar el dinero dos veces.</Alert>
        {problem && <Alert tone="error" action={problem.code === 'IDEMPOTENCY_CONFLICT' && <Link href={`/finanzas/${id}`}>Ver el ingreso guardado</Link>}>{problem.message}</Alert>}
        {projects.status !== undefined && !projects.rows && <Alert tone="error" action={<Button variant="tertiary" onClick={projects.reload}>Intentar de nuevo</Button>}>No pudimos cargar tus obras.</Alert>}
        <TextField label="¿Cuánto recibiste?" name="total" inputMode="decimal" autoComplete="off" hint={isExempt ? 'El total, exento de IVA.' : 'El total, con IVA.'} error={wrong.total ?? fields.total_cents} />
        <fieldset className="cc-choices" aria-describedby={fields.category && 'no-category'}>
          <legend>Categoría</legend>
          <div className="cc-options">{Object.entries(incomeCategories).map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="category" value={value} />{label}</label>)}</div>
          {fields.category && <p id="no-category" className="cc-field__error" role="alert">{fields.category}</p>}
        </fieldset>
        <SelectField label={needsProject ? 'Obra' : 'Obra (opcional)'} name="project_id" value={project} onChange={(event) => setProject(event.target.value)} error={fields.project_id}>
          <option value="">{needsProject ? 'Elige una obra' : 'Sin obra'}</option>
          {projects.rows?.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
        <TextField label="Descripción" name="description" maxLength={500} error={fields.description} />
        <div className="cc-row">
          <TextField label="Fecha" type="date" name="occurred_on" defaultValue={today} max={today} error={wrong.occurred_on ?? fields.occurred_on} />
          <SelectField label="Forma de pago" name="payment_method" defaultValue="" error={fields.payment_method}>
            <option value="">Elige la forma de pago</option>
            {Object.entries(paymentMethods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
        </div>
        <label className="cc-choice"><span><input type="checkbox" name="has_invoice" /> Lleva factura</span></label>
        <Button type="submit" busy={busy}>Guardar ingreso</Button>
      </form>
    </Screen>
  );
}
