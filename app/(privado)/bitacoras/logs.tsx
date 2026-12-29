'use client';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { useRecords } from '@/components/offline/sync';
import { SelectField } from '@/components/ui/field';
import { LoadingList, Message } from '@/components/ui/states';
import { LogList } from './log-list';

export function Logs() {
  const projects = useRecords<{ id: string; name: string; status: string }>('project');
  const [asked, setAsked] = useState<string>();
  const project = projects?.find(({ id }) => id === asked) ?? projects?.find(({ status }) => status === 'active') ?? projects?.[0];
  return (
    <Screen title="Bitácoras" subtitle={project?.name} needs="daily_log.read">
      {!projects && <LoadingList label="Buscando tus obras" />}
      {projects?.length === 0 && <Message title="Aún no tienes obras" detail="Las bitácoras se llevan por obra." />}
      {project && (
        <>
          <SelectField label="Obra" value={project.id} onChange={(event) => setAsked(event.target.value)}>
            {projects!.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
          </SelectField>
          <LogList key={project.id} projectId={project.id} />
        </>
      )}
    </Screen>
  );
}
