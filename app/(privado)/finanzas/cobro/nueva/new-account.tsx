'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { useList } from '@/components/use-list';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import type { TaxKind } from '@/core/shared/tax-kind';

type Named = { id: string; name: string };
const someoneElse = 'other';

/** An account that does not come from an estimate: another advance of a project, or anything else that is owed. */
export function NewAccount() {
  const router = useRouter();
  const needsProject = permissions['income.create'][useMember().organization.role] !== 'organization';
  const { busy, problem, send } = useSend();
  // The same while it is open: a lost answer does not save two.
  const [id] = useState(() => crypto.randomUUID());
  const [type, setType] = useState<'advance' | 'other'>('advance');
  const [project, setProject] = useState('');
  const [client, setClient] = useState('');
  const [wrong, setWrong] = useState<string>();
  const projects = useList<Named & { tax_kind?: TaxKind }>('/api/projects', { limit: '100' });
  const clients = useList<Named>('/api/clients', { limit: '100' });
  const isExempt = projects.rows?.some((one) => one.id === project && one.tax_kind === 'exempt');
  const isAdvance = type === 'advance';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const total_cents = centsOf(text('total')) ?? 0;
    setWrong(total_cents > 0 ? undefined : 'Escribe un monto mayor a cero.');
    if (total_cents <= 0) return;
    const common = { id, source_type: type, description: text('description'), due_date: text('due_date'), total_cents };
    const more = isAdvance ? { project_id: text('project_id') } : { project_id: text('project_id') || null, client_id: client && client !== someoneElse ? client : null, debtor_name: client === someoneElse ? text('debtor_name') || null : null, has_invoice: form.has('has_invoice') };
    if (await send('POST', '/api/receivables', { ...common, ...more })) router.push(`/finanzas/cobro/${id}`);
  }
  const { fields = {} } = problem ?? {};
  return (
    <Screen title="Nueva cuenta por cobrar" back="/finanzas/cobro" needs="income.create">
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error">{problem.message}</Alert>}
        {[projects, clients].some(({ status, rows }) => status !== undefined && !rows) && <Alert tone="error" action={<Button variant="tertiary" onClick={() => { projects.reload(); clients.reload(); }}>Intentar de nuevo</Button>}>No pudimos cargar tus obras y clientes.</Alert>}
        <fieldset className="cc-choices">
          <legend>¿Qué te deben?</legend>
          <div className="cc-options">{([['advance', 'Anticipo de una obra'], ['other', 'Otra cuenta']] as const).map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="type" checked={type === value} onChange={() => setType(value)} />{label}</label>)}</div>
        </fieldset>
        <SelectField label={isAdvance || needsProject ? 'Obra' : 'Obra (opcional)'} name="project_id" value={project} onChange={(event) => setProject(event.target.value)} error={fields.project_id} hint={isAdvance ? 'Lo debe el cliente de la obra.' : undefined}>
          <option value="">{isAdvance || needsProject ? 'Elige una obra' : 'Sin obra'}</option>
          {projects.rows?.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
        {!isAdvance && (
          <SelectField label="¿Quién te debe?" value={client} error={fields.client_id ?? (client ? undefined : fields.debtor_name)} hint={clients.next.isLeft ? 'Aparecen los primeros 100 clientes.' : undefined} onChange={(event) => setClient(event.target.value)}>
            <option value="">Elige un cliente</option>
            {clients.rows?.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
            <option value={someoneElse}>Otra persona o empresa</option>
          </SelectField>
        )}
        {!isAdvance && client === someoneElse && <TextField label="Nombre de quien te debe" name="debtor_name" maxLength={200} autoComplete="off" error={fields.debtor_name} />}
        <TextField label="Descripción" name="description" maxLength={500} placeholder={isAdvance ? 'Segundo anticipo' : 'Venta de madera'} error={fields.description} />
        <TextField label="¿Cuánto te deben?" name="total" inputMode="decimal" autoComplete="off" hint={isExempt ? 'El total, exento de IVA.' : 'El total, con IVA.'} error={wrong ?? fields.total_cents} />
        <TextField label="Vence" type="date" name="due_date" error={fields.due_date} />
        {!isAdvance && <label className="cc-choice"><span><input type="checkbox" name="has_invoice" /> Lleva factura</span></label>}
        <Button type="submit" busy={busy}>Guardar cuenta</Button>
      </form>
    </Screen>
  );
}
