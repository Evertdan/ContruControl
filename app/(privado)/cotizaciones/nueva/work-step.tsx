'use client';
import { SelectField, TextField } from '@/components/ui/field';
import { Stepper } from '@/components/ui/stepper';
import { useList } from '@/components/use-list';
import { type Draft, step } from '@/core/quotes/domain/draft';

type Props = { draft: Draft; errors: Record<string, string>; isApplying: boolean; onChange: (change: Partial<Draft>) => void; onTemplate: (id: string) => void };

export function WorkStep({ draft, errors, isApplying, onChange, onTemplate }: Props) {
  const { status, rows } = useList<{ id: string; name: string }>('/api/quote-templates', { limit: '100' }, { type: 'quote_template', text: ({ name }) => name });
  const options = rows ?? (draft.template ? [draft.template] : []);
  return (
    <>
      <TextField label="Nombre de la obra" maxLength={200} value={draft.project_name} error={errors.project_name} onChange={(event) => onChange({ project_name: event.target.value })} />
      <TextField label="Ubicación (opcional)" autoComplete="off" maxLength={300} value={draft.location} error={errors.location} onChange={(event) => onChange({ location: event.target.value })} />
      <SelectField label="Tipo de obra" value={draft.template?.id ?? ''} hint={status !== undefined && !rows ? 'No pudimos cargar tus plantillas. Puedes seguir sin una.' : 'Cada tipo es una de tus plantillas.'} disabled={isApplying} onChange={(event) => onTemplate(event.target.value)}>
        <option value="">Sin plantilla</option>
        {options.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </SelectField>
      <Stepper label="Superficie" hint="Metros cuadrados" value={draft.surface_m2} error={errors.surface_m2} onChange={(surface_m2) => onChange({ surface_m2 })} onStep={(direction) => onChange({ surface_m2: step(draft.surface_m2, direction * 10, 0) })} />
      <Stepper label="Niveles" hint="Pisos de la obra" value={draft.levels} error={errors.levels} onChange={(levels) => onChange({ levels })} onStep={(direction) => onChange({ levels: step(draft.levels, direction, 0) })} />
      <p className="cc-note">Con estos datos calculamos las cantidades. Podrás ajustarlas en el siguiente paso.</p>
    </>
  );
}
