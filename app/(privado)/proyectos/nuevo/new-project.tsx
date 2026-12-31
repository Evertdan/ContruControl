'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadingList } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { toRate } from '@/core/shared/percent';
import type { TaxChoice } from '@/core/shared/tax-kind';
import { ClientStep } from '../../cotizaciones/nueva/client-step';
import { TaxKindFields } from '../../cotizaciones/nueva/tax-kind-fields';
import { daysOf, WorkFields } from '../work-fields';

type Client = { id: string; name: string };
type Person = { id: string; name: string | null; email: string; role: string; status: string; is_me: boolean };

/** Arriving from a client, it is already chosen. One that cannot be read is chosen by hand. */
export function NewProject({ clientId }: { clientId?: string | undefined }) {
  const { status, data } = useLoad<Client>(clientId ? `/api/clients/${encodeURIComponent(clientId)}` : '/api/me');
  if (status === undefined) return <Screen title="Nueva obra" back="/proyectos" needs="project.create"><LoadingList label="Preparando la obra" /></Screen>;
  return <ProjectForm from={clientId ? data : undefined} />;
}

function ProjectForm({ from }: { from: Client | undefined }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const team = useLoad<{ items: Person[] }>('/api/settings/team');
  const [client, setClient] = useState(from);
  const [tax, setTax] = useState<TaxChoice>({ tax_kind: 'general' });
  // Sending it again after losing the signal does not create another.
  const [id] = useState(() => crypto.randomUUID());
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { contract, advance, manager, resident, execution_days, is_housing: _, builds_it_all: __, ...written } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const saved = await send('POST', '/api/projects', {
      ...written, id, client_id: client?.id ?? '', execution_days: daysOf(execution_days!), contract_cents: centsOf(contract!) ?? contract, advance_rate: toRate(numberText(advance!.trim()) || '0'), members: [manager, resident].filter(Boolean),
    });
    if (saved) router.replace(`/proyectos/${id}`);
  }
  const people = (name: string, label: string, role: string) => (
    <SelectField label={label} name={name}>
      <option value="">Elegir después</option>
      {(team.data?.items ?? []).filter((one) => one.role === role && one.status === 'active' && !one.is_me).map((one) => <option key={one.id} value={one.id}>{one.name ?? one.email}</option>)}
    </SelectField>
  );
  const actions = <><Link className="cc-btn cc-btn--secondary" href="/proyectos">Cancelar</Link><Button type="submit" form="project" busy={busy}><Icon name="check" />Crear obra</Button></>;
  return (
    <Screen title="Nueva obra" back="/proyectos" needs="project.create" action={actions} footer={<Button type="submit" form="project" busy={busy}>Crear obra</Button>}>
      {problem && <Alert tone="error">{problem.fields.members ?? problem.message}</Alert>}
      <section className="cc-desktop-card cc-section" aria-labelledby="data">
        <h2 id="data" className="cc-only-desktop">Datos</h2>
        {client ? (
          <div className="cc-card">
            <div className="cc-split"><p>Cliente<strong className="cc-block">{client.name}</strong></p><Button variant="tertiary" onClick={() => setClient(undefined)}>Cambiar cliente</Button></div>
            {problem?.fields.client_id && <p className="cc-field__error">{problem.fields.client_id}</p>}
          </div>
        ) : <section className="cc-card cc-section" aria-label="Cliente"><ClientStep client={undefined} {...(problem?.fields.client_id && { error: problem.fields.client_id })} onChange={setClient} /></section>}
        <form id="project" className="cc-form" onSubmit={submit} noValidate>
          <WorkFields fields={problem?.fields}>
            <div className="cc-row">
              <TextField label="Contrato sin IVA" inputMode="decimal" name="contract" error={problem?.fields.contract_cents} />
              <TextField label="Anticipo %" inputMode="decimal" name="advance" defaultValue="0" hint="Si hay anticipo, creamos su cuenta por cobrar." error={problem?.fields.advance_rate} />
            </div>
            <TaxKindFields choice={tax} onChange={setTax} />
            <div className="cc-row">{people('manager', 'Gerente', 'manager')}{people('resident', 'Residente', 'resident')}</div>
            {team.status !== undefined && !team.data && <p className="cc-note">No pudimos cargar a tu equipo. Puedes asignarlo después.</p>}
          </WorkFields>
        </form>
      </section>
      <Alert tone="info">Si vienes de una cotización aceptada, conviértela y no captures dos veces.</Alert>
    </Screen>
  );
}
