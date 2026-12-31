'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField, TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { numberText } from '@/core/shared/number';
import { ConceptPicker, type Picked } from './concept-picker';

const amounts = [['fixed_quantity', 'Cantidad fija'], ['per_m2', 'Por m² de obra'], ['per_level', 'Por nivel']] as const;
type Rule = Record<(typeof amounts)[number][0], string>;
export type Item = Rule & { concept_id: string; name: string; category: string; unit: string; cost_cents: number };
export type Template = { id: string; name: string; description: string | null; version: number; archived_at: string | null; items: Item[] };

const place = '/cotizaciones/plantillas';
const save = 'Guardar plantilla';

function TemplateForm({ template, onReload }: { template?: Template; onReload?: () => void }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const [items, setItems] = useState(template?.items ?? []);
  const [isPicking, setIsPicking] = useState(false);
  // Sending it again after losing the signal does not create another.
  const [newId] = useState(() => crypto.randomUUID());
  const fields = problem?.fields ?? {};
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { name, description } = Object.fromEntries(new FormData(event.currentTarget));
    const rules = items.map(({ concept_id, fixed_quantity, per_m2, per_level }) => ({ concept_id, fixed_quantity: numberText(fixed_quantity.trim()) || '0', per_m2: numberText(per_m2.trim()) || '0', per_level: numberText(per_level.trim()) || '0' }));
    const saved = template
      ? await send<Template>('PATCH', `/api/quote-templates/${template.id}`, { name, description, items: rules, version: template.version })
      : await send<Template>('POST', '/api/quote-templates', { name, description, items: rules, id: newId });
    if (saved) router.replace(`${place}/${saved.id}`);
  }
  function add({ id, name, category, unit, cost_cents }: Picked) {
    setItems([...items, { concept_id: id, name, category, unit, cost_cents, fixed_quantity: '', per_m2: '', per_level: '' }]);
    setIsPicking(false);
  }
  const change = (at: number, rule: Partial<Rule>) => setItems(items.map((one, index) => (index === at ? { ...one, ...rule } : one)));
  return (
    <>
      <form id="template" method="post" className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && onReload && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        <TextField label="Nombre" name="name" maxLength={200} defaultValue={template?.name} error={fields.name} />
        <TextAreaField label="Descripción (opcional)" name="description" rows={2} maxLength={500} defaultValue={template?.description ?? ''} error={fields.description} />
        <h2>Conceptos</h2>
        <p className="cc-note">La cantidad de cada uno es la fija, más lo que indiques por cada m² y por cada nivel. Deja en blanco lo que no uses.</p>
        {fields.items && <p className="cc-field__error" role="alert">{fields.items}</p>}
        {items.map((one, index) => (
          <fieldset key={one.concept_id} className="cc-card cc-choices">
            <legend className="cc-hidden">{one.name}</legend>
            <div className="cc-member"><span className="cc-grow"><strong>{one.name}</strong><span className="cc-note cc-block">{one.category} · {one.unit}</span></span><Button variant="tertiary" aria-label={`Quitar ${one.name}`} onClick={() => setItems(items.filter((other) => other !== one))}>Quitar</Button></div>
            <div className="cc-options cc-inset">
              {amounts.map(([key, label]) => <TextField key={key} label={label} inputMode="decimal" value={one[key]} error={fields[`items.${index}.${key}`]} onChange={(event) => change(index, { [key]: event.target.value })} />)}
            </div>
            {fields[`items.${index}`] && <p className="cc-field__error cc-inset" role="alert">{fields[`items.${index}`]}</p>}
          </fieldset>
        ))}
        <Button variant="secondary" onClick={() => setIsPicking(true)}>Agregar concepto</Button>
        <Button type="submit" busy={busy} className="cc-desktop-action">{save}</Button>
      </form>
      {isPicking && <ConceptPicker taken={items.map(({ concept_id }) => concept_id)} onPick={add} onClose={() => setIsPicking(false)} />}
    </>
  );
}

const footer = <Button type="submit" form="template">{save}</Button>;

export function NewTemplate() {
  return <Screen title="Nueva plantilla" back={place} needs="concept.write" footer={footer}><TemplateForm /></Screen>;
}

export function EditTemplate({ id }: { id: string }) {
  const { status, data: template, reload } = useLoad<Template>(`/api/quote-templates/${id}`);
  return (
    <Screen title="Editar plantilla" back={`${place}/${id}`} needs="concept.write" footer={template && footer}>
      {status === undefined && <LoadingList label="Cargando la plantilla" />}
      {status === 404 && <Message title="No encontramos esta plantilla" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !template && <LoadProblem status={status} title="No pudimos cargar esta plantilla" onRetry={reload} />}
      {template && <TemplateForm key={template.version} template={template} onReload={reload} />}
    </Screen>
  );
}
