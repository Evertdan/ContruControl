'use client';
import { type FormEvent, useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField } from '@/components/ui/field';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { permissions } from '@/core/shared/permissions';

/** How a project goes, to send it to the client. It leaves without amounts unless somebody who sees them adds them. */
export function ProjectReport({ asked }: { asked: string }) {
  const { organization: { role } } = useMember();
  const seesMoney = Boolean(permissions['project.read_costs'][role]);
  const { status, rows, reload, next } = useList<{ id: string; name: string }>('/api/projects', { limit: '100' });
  const [project, setProject] = useState(asked);
  const [error, setError] = useState<string>();
  const [withCosts, setWithCosts] = useState(false);
  const [ask, setAsk] = useState<string>();
  const name = rows?.find(({ id }) => id === project)?.name ?? 'la obra';
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(project ? undefined : 'Elige una obra.');
    if (!project) return;
    const form = new FormData(event.currentTarget);
    setAsk(JSON.stringify({ kind: 'project', project_id: project, note: String(form.get('note')).trim(), with_collected: form.has('with_collected'), with_costs: withCosts }));
  }
  return (
    <Screen title="Reporte de obra" back={asked ? `/proyectos/${asked}` : seesMoney ? '/reportes' : '/proyectos'} needs="project.read">
      {status === undefined && <LoadingList label="Cargando tus obras" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar tus obras" onRetry={reload} />}
      {rows && (
        <form className="cc-form" onSubmit={submit} noValidate>
          <SelectField label="Obra" value={project} error={error} hint={next.isLeft ? 'Aparecen las primeras 100 obras.' : undefined} onChange={(event) => setProject(event.target.value)}>
            <option value="">Elige una obra</option>
            {rows.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
            {asked && !rows.some(({ id }) => id === asked) && <option value={asked}>Obra elegida</option>}
          </SelectField>
          <TextAreaField label="Nota de avance (opcional)" name="note" maxLength={1000} rows={4} hint="El reporte ya incluye el avance y el estado de cada partida." />
          {seesMoney && (
            <>
              <label className="cc-check"><input type="checkbox" name="with_collected" />Incluir importes cobrados</label>
              <label className="cc-check"><input type="checkbox" checked={withCosts} onChange={(event) => setWithCosts(event.target.checked)} />Incluir costos y utilidad</label>
              {withCosts && <Alert tone="warning">Solo para uso interno: no lo mandes al cliente.</Alert>}
            </>
          )}
          <Button type="submit">Preparar PDF</Button>
        </form>
      )}
      {ask && <PdfSheet title={`Reporte de ${name}`} address="/api/reports" ask={ask} gone="No encontramos esta obra." name={`Reporte de ${name}`} onClose={() => setAsk(undefined)} />}
    </Screen>
  );
}
