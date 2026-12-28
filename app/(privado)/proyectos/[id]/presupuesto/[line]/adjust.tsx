'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { adjustment, type Category, plainMoney } from '../line';

type Props = { project: string; line: string; onClose: () => void; onDone: () => void };

/** What a line is expected to cost, with the reason. It starts from what it has now. */
export function Adjust({ project, line, onClose, onDone }: Props) {
  const url = `/api/projects/${project}/budget-categories`;
  const { status, data, reload } = useLoad<{ data: Category[] }>(url);
  const { busy, problem, send } = useSend();
  const [typed, setTyped] = useState<string>();
  const [reason, setReason] = useState('');
  const known = data?.data.find(({ id }) => id === line);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !known) return;
    if (await send('PATCH', `${url}/${line}`, adjustment(known, typed ?? plainMoney(known.budget_cents), reason))) onDone();
    // Somebody else changed it: the next try goes over what it has now.
    else reload();
  }
  return (
    <Sheet open title="Ajustar presupuesto" onClose={() => { if (!busy) onClose(); }}>
      {status === undefined && <LoadingList label="Cargando la partida" />}
      {status !== undefined && !known && <LoadProblem status={status} title="No pudimos cargar la partida" onRetry={reload} />}
      {known && (
        <form className="cc-form" onSubmit={submit} noValidate>
          {problem && <Alert tone="error">{problem.message}</Alert>}
          <TextField label={`Presupuesto de ${known.name}`} inputMode="decimal" value={typed ?? plainMoney(known.budget_cents)} error={problem?.fields.budget_cents} onChange={(event) => setTyped(event.target.value)} />
          <TextAreaField label="Motivo del cambio" rows={2} maxLength={500} value={reason} error={problem?.fields.reason} onChange={(event) => setReason(event.target.value)} />
          <Alert tone="info">Queda registro del cambio, de quién lo hizo y del importe anterior.</Alert>
          <div className="cc-row">
            <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
            <Button type="submit" busy={busy}>Guardar</Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
