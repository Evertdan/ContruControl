'use client';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { centsOf, formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import type { CompanyData } from '../empresa/company-fields';
import { SettingsTabs } from '../tabs';

const shown = (cents: number) => formatMxn(BigInt(cents));
const names = ['auto_approve_limit_cents', 'manager_approve_limit_cents'] as const;

export function ApprovalLimits() {
  const { organization, reload: reloadMember } = useMember();
  const { status, data, reload } = useLoad<CompanyData>('/api/settings/organization');
  const [isSaved, setIsSaved] = useState(false);
  const canEdit = Boolean(permissions['organization.update'][organization.role]);
  return (
    <Screen title="Límites" subtitle="Gastos y pedidos, con IVA" back="/ajustes" needs="organization.read" footer={data && canEdit && <Button type="submit" form="limits">Guardar límites</Button>}>
      <SettingsTabs />
      {isSaved && <Alert tone="success">Guardamos los límites. Aplican desde el siguiente gasto o pedido.</Alert>}
      {status === undefined && !data && <LoadingList label="Cargando los límites" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar los límites" onRetry={reload} />}
      {data && !canEdit && <Alert tone="info">Solo un Admin puede cambiar estos límites.</Alert>}
      {data && <LimitsForm key={data.version} company={data} canEdit={canEdit} onEdit={() => setIsSaved(false)} onReload={reload} onDone={() => { setIsSaved(true); reload(); reloadMember(); }} />}
    </Screen>
  );
}

type Props = { company: CompanyData; canEdit: boolean; onEdit: () => void; onReload: () => void; onDone: () => void };
function LimitsForm({ company, canEdit, onEdit, onReload, onDone }: Props) {
  const { busy, problem, send } = useSend();
  const [texts, setTexts] = useState(() => names.map((name) => shown(company[name]).slice(1)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [direct, manager] = texts.map(centsOf);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    onEdit();
    const wrong = Object.fromEntries(names.filter((_, place) => centsOf(texts[place]!) === undefined).map((name) => [name, 'Escribe un monto, por ejemplo 2,000.00.']));
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    // Every field travels, so the data that has its own screen goes as it is.
    const { logo_file_id: _, ...current } = company;
    if (await send('PATCH', '/api/settings/organization', { ...current, auto_approve_limit_cents: direct, manager_approve_limit_cents: manager })) onDone();
  }
  const field = (place: 0 | 1) => ({
    inputMode: 'decimal' as const, autoComplete: 'off', value: texts[place], error: errors[names[place]] ?? problem?.fields[names[place]],
    onChange: (event: { target: { value: string } }) => { setErrors({}); setTexts((all) => all.map((one, index) => (index === place ? event.target.value : one))); },
  });
  const facts = direct !== undefined && manager !== undefined && direct <= manager && [[`Hasta ${shown(direct)}`, 'Pasa directo'], [`Hasta ${shown(manager)}`, 'Gerente'], [`Más de ${shown(manager)}`, 'Admin']];
  return (
    <form id="limits" onSubmit={submit} noValidate>
      <fieldset className="cc-form cc-fieldset" disabled={!canEdit}>
        <legend className="cc-hidden">Límites de autorización</legend>
        {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        <TextField label="Sin autorización, hasta" {...field(0)} />
        <TextField label="Autoriza el gerente, hasta" hint="Más de eso lo autoriza un Admin." {...field(1)} />
        {facts && (
          <section className="cc-card cc-section" aria-labelledby="result">
            <h2 id="result">Así queda</h2>
            <dl className="cc-facts">{facts.map(([label, value]) => <div key={value}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>
        )}
        <Alert tone="info">Contamos lo que cada persona acumula en el día, para que un gasto no se divida.</Alert>
        {canEdit && <Button type="submit" busy={busy} className="cc-desktop-action">Guardar límites</Button>}
      </fieldset>
    </form>
  );
}
