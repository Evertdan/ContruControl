'use client';
import { type FormEvent, useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { SelectField, TextAreaField } from '@/components/ui/field';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { Preview } from './preview';
import { permissions } from '@/core/shared/permissions';

/** How a project goes, to send it to the client. It leaves without amounts unless somebody who sees them adds them. */
export function ProjectReport({ asked }: { asked: string }) {
  const { organization: { role } } = useMember();
  const seesMoney = Boolean(permissions['project.read_costs'][role]);
  const { status, rows, reload, next } = useList<{ id: string; name: string }>('/api/projects', { limit: '100' });
  const [project, setProject] = useState(asked);
  const [error, setError] = useState<string>();
  const [withCosts, setWithCosts] = useState(false);
  const [withCollected, setWithCollected] = useState(false);
  const [note, setNote] = useState('');
  const [ask, setAsk] = useState<string>();
  const name = rows?.find(({ id }) => id === project)?.name ?? 'la obra';
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(project ? undefined : 'Elige una obra.');
    if (!project) return;
    setAsk(JSON.stringify({ kind: 'project', project_id: project, note: note.trim(), with_collected: withCollected, with_costs: withCosts }));
  }
  // Both open the same sheet, which downloads or shares.
  const actions = rows && (
    <>
      <Button type="submit" form="project-report" variant="secondary"><Icon name="download" />Descargar</Button>
      <Button type="submit" form="project-report"><Icon name="upload" />Compartir</Button>
    </>
  );
  return (
    <Screen title="Reporte de obra" subtitle={rows?.find(({ id }) => id === project)?.name} back={asked ? `/proyectos/${asked}` : seesMoney ? '/reportes' : '/proyectos'} needs="project.read" action={actions} footer={actions && <div className="cc-row cc-row--fill">{actions}</div>}>
      {status === undefined && <LoadingList label="Cargando tus obras" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar tus obras" onRetry={reload} />}
      {rows && (
        <form id="project-report" className="cc-form" onSubmit={submit} noValidate>
          <SelectField label="Obra" value={project} error={error} hint={next.isLeft ? 'Aparecen las primeras 100 obras.' : undefined} onChange={(event) => setProject(event.target.value)}>
            <option value="">Elige una obra</option>
            {rows.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
            {asked && !rows.some(({ id }) => id === asked) && <option value={asked}>Obra elegida</option>}
          </SelectField>
          {project && <div className="cc-only-phone"><Preview key={project} id={project} name={name} note={note.trim()} withCollected={withCollected} /></div>}
          <TextAreaField label="Nota de avance (opcional)" name="note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} rows={4} hint="El reporte ya incluye el avance y el estado de cada partida." />
          {seesMoney && (
            <div className="cc-card cc-list cc-list--plain cc-switches">
              <label className="cc-check"><input type="checkbox" checked={withCollected} onChange={(event) => setWithCollected(event.target.checked)} />Incluir importes cobrados</label>
              <label className="cc-check"><input type="checkbox" checked={withCosts} onChange={(event) => setWithCosts(event.target.checked)} /><span>Incluir costos y utilidad<span className="cc-note cc-block">Solo para uso interno</span></span></label>
              {withCosts && <Alert tone="warning">Solo para uso interno: no lo mandes al cliente.</Alert>}
            </div>
          )}
        </form>
      )}
      {ask && <PdfSheet title={`Reporte de ${name}`} address="/api/reports" ask={ask} gone="No encontramos esta obra." name={`Reporte de ${name}`} onClose={() => setAsk(undefined)} />}
    </Screen>
  );
}
