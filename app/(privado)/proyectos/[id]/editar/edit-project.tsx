'use client';
import { useRouter } from 'next/navigation';
import type { FormEvent } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { daysOf, WorkFields } from '../../work-fields';
import type { Project } from '../project-detail';

/** The client, the contract and the advance stay as they were agreed: their account already exists. */
export function EditProject({ id }: { id: string }) {
  const router = useRouter();
  const { status, data: project, reload } = useLoad<Project>(`/api/projects/${id}`);
  const { busy, problem, send } = useSend();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const written = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    if (await send('PATCH', `/api/projects/${id}`, { ...written, version: project!.version, execution_days: daysOf(written.execution_days!) })) router.replace(`/proyectos/${id}`);
  }
  return (
    <Screen title="Editar obra" subtitle={project?.name} back={`/proyectos/${id}`} needs="project.update" footer={project && <Button type="submit" form="project" busy={busy}>Guardar cambios</Button>}>
      {status === undefined && <LoadingList label="Cargando la obra" />}
      {status === 404 && <Message title="No encontramos esta obra" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !project && <LoadProblem status={status} title="No pudimos cargar esta obra" onRetry={reload} />}
      {project && (
        <form key={project.version} id="project" className="cc-form" onSubmit={submit} noValidate>
          {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={reload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
          <WorkFields project={project} fields={problem?.fields} />
          <p className="cc-note">El cliente, el contrato y el anticipo no se cambian aquí: ya tienen su cuenta por cobrar.</p>
          <Button type="submit" busy={busy} className="cc-desktop-action">Guardar cambios</Button>
        </form>
      )}
    </Screen>
  );
}
