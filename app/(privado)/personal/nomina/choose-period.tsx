'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { paySpans, type Span } from '@/core/people/domain/pay-dates';
import { todayIn } from '@/core/shared/dates';
import type { Payroll, Period } from './payroll';

type Props = { /** To change it. Without one, it opens a new one. */ period?: Period; onDone: (saved: Payroll) => void; onClose: () => void };
export function ChoosePeriod({ period, onDone, onClose }: Props) {
  const { busy, problem, send } = useSend();
  const projects = useLoad<{ data: { id: string; name: string }[] }>('/api/projects?limit=100');
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [usual] = useState(() => paySpans(today));
  const [span, setSpan] = useState<Span>(period ?? usual[0]!.span);
  const [projectId, setProjectId] = useState(period?.project_id ?? '');
  // The same while it is open: a lost answer does not open two.
  const [id] = useState(() => crypto.randomUUID());
  const { fields = {}, message } = problem ?? {};
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const body = { starts_on: span.starts_on, ends_on: span.ends_on, project_id: projectId || null };
    const saved = await (period ? send<Payroll>('PATCH', `/api/payroll-periods/${period.id}`, { version: period.version, ...body }) : send<Payroll>('POST', '/api/payroll-periods', { id, ...body }));
    if (saved) onDone(saved);
  }
  const others = projects.data?.data ?? [];
  return (
    <Sheet open title={period ? 'Cambiar periodo' : 'Elegir periodo'} onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {message && Object.keys(fields).length === 0 && <Alert tone="error">{message}</Alert>}
        <div className="cc-pills" role="group" aria-label="Periodo">
          {usual.map(({ label, span: one }) => <button key={label} type="button" className="cc-pill" aria-pressed={one.starts_on === span.starts_on && one.ends_on === span.ends_on} onClick={() => setSpan(one)}>{label}</button>)}
        </div>
        <div className="cc-pair">
          <TextField label="Desde" type="date" max={today} value={span.starts_on} error={fields.starts_on} onChange={(event) => setSpan({ ...span, starts_on: event.target.value })} />
          <TextField label="Hasta" type="date" value={span.ends_on} error={fields.ends_on} onChange={(event) => setSpan({ ...span, ends_on: event.target.value })} />
        </div>
        <SelectField label="Obra" value={projectId} error={fields.project_id} hint={projects.status !== undefined && !projects.data ? 'No pudimos cargar tus obras. Puedes calcularlas todas.' : undefined} onChange={(event) => setProjectId(event.target.value)}>
          <option value="">Todas las obras</option>
          {period?.project_id && !others.some((one) => one.id === period.project_id) && <option value={period.project_id}>{period.project_name}</option>}
          {others.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Volver</Button>
          <Button type="submit" busy={busy}>{period ? 'Aplicar' : 'Calcular'}</Button>
        </div>
      </form>
    </Sheet>
  );
}
