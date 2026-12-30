'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField, TextField } from '@/components/ui/field';
import { useSend } from '@/components/use-send';
import { numberText } from '@/core/shared/number';
import { toPercent, toRate } from '@/core/shared/percent';
import { DocumentPreview } from './document-preview';

type Texts = Record<'tax_regime' | 'rfc' | 'address' | 'phone' | 'document_header_text' | 'document_footer_text' | 'logo_file_id', string | null>;
export type CompanyData = Texts & Record<'name' | 'document_primary_color' | 'tax_rate' | 'progress_gap_alert', string> & Record<'quote_validity_days' | 'auto_approve_limit_cents' | 'manager_approve_limit_cents' | 'version', number>;
type Props = { id: string; company: CompanyData; canEdit: boolean; onEdit: () => void; onReload: () => void; onDone: () => void };

export function CompanyFields({ id, company, canEdit, onEdit, onReload, onDone }: Props) {
  const { busy, problem, send } = useSend();
  const [shown, setShown] = useState<Partial<CompanyData>>(company);
  const errors = problem?.fields ?? {};
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    onEdit();
    const written = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    // Every field travels, so the limits that have their own screen go as they are.
    const { logo_file_id: _, ...current } = company;
    const days = written.quote_validity_days!.trim();
    const body = { ...current, ...written, tax_rate: toRate(numberText(written.tax_rate!)), progress_gap_alert: toRate(numberText(written.progress_gap_alert!)), quote_validity_days: days ? Number(days) : null };
    if (await send('PATCH', '/api/settings/organization', body)) onDone();
  }
  const text = (name: keyof Texts | 'name') => ({ name, defaultValue: company[name] ?? '', error: errors[name] });
  return (
    <form id={id} onSubmit={submit} onChange={(event) => setShown(Object.fromEntries(new FormData(event.currentTarget)))} noValidate>
      <fieldset className="cc-form cc-fieldset" disabled={!canEdit}>
        <legend>Datos de la empresa</legend>
        {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        <div className="cc-pair">
          <TextField label="Nombre" autoComplete="organization" {...text('name')} />
          <TextField label="RFC" autoCapitalize="characters" {...text('rfc')} />
        </div>
        <TextField label="Régimen fiscal" list={`${id}-regimes`} hint="Escríbelo como aparece en tu constancia." {...text('tax_regime')} />
        <datalist id={`${id}-regimes`}><option value="Régimen Simplificado de Confianza" /><option value="General de Ley Personas Morales" /></datalist>
        <TextAreaField label="Dirección fiscal" rows={3} {...text('address')} />
        <TextField label="Teléfono" type="tel" autoComplete="tel" {...text('phone')} />
        <div className="cc-pair cc-pair--short">
          <TextField label="IVA %" inputMode="decimal" name="tax_rate" defaultValue={toPercent(company.tax_rate)} error={errors.tax_rate} />
          <TextField label="Validez de cotización, días" inputMode="numeric" name="quote_validity_days" defaultValue={company.quote_validity_days} error={errors.quote_validity_days} />
        </div>
        <TextField label="Brecha de avance %" inputMode="decimal" hint="Avisa cuando el avance físico y lo cobrado se separan más de este porcentaje." name="progress_gap_alert" defaultValue={toPercent(company.progress_gap_alert)} error={errors.progress_gap_alert} />
        <TextField label="Texto al inicio de tus documentos" {...text('document_header_text')} />
        <TextField label="Texto al pie de tus documentos" {...text('document_footer_text')} />
        <TextField label="Color de tus documentos" type="color" name="document_primary_color" defaultValue={company.document_primary_color.toLowerCase()} error={errors.document_primary_color} />
        <DocumentPreview company={shown} logoId={company.logo_file_id} />
        {canEdit && <Button type="submit" busy={busy} className="cc-desktop-action">Guardar cambios</Button>}
      </fieldset>
    </form>
  );
}
