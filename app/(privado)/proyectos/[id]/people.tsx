'use client';
import { type FormEvent, useState } from 'react';
import { roleNames } from '@/components/navigation/modules';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import type { Role } from '@/core/shared/permissions';

type Person = { id: string; name: string | null; role: Role; status: 'pending' | 'active' | 'revoked' };
type Team = { version: number; members: Person[]; /** Only for whoever can change them. */ available?: Person[] };

const nameOf = (one: Person) => one.name ?? 'Persona invitada';
const detailOf = (one: Person) => `${roleNames[one.role]}${one.status === 'pending' ? ' · todavía no entra' : one.status === 'revoked' ? ' · sin acceso' : ''}`;

export function People({ id }: { id: string }) {
  const { status, data: team, reload } = useLoad<Team>(`/api/projects/${id}/members`);
  const [isEditing, setIsEditing] = useState(false);
  return (
    <section className="cc-card cc-section" aria-labelledby="people">
      <div className="cc-split cc-split--wrap"><h2 id="people">Gerente y residente</h2>{team?.available && <Button variant="tertiary" onClick={() => setIsEditing(true)}>Cambiar</Button>}</div>
      {status === undefined && <LoadingList label="Cargando a las personas" />}
      {status !== undefined && !team && <LoadProblem status={status} title="No pudimos cargar a las personas" onRetry={reload} />}
      {team?.members.length === 0 && <p className="cc-note">Nadie está asignado todavía.</p>}
      {team && team.members.length > 0 && <dl className="cc-facts">{team.members.map((one) => <div key={one.id}><dt>{detailOf(one)}</dt><dd>{nameOf(one)}</dd></div>)}</dl>}
      {isEditing && team?.available && <Edit key={team.version} id={id} team={team} onClose={() => setIsEditing(false)} onReload={reload} onDone={() => { setIsEditing(false); reload(); }} />}
    </section>
  );
}

function Edit({ id, team, onClose, onReload, onDone }: { id: string; team: Team; onClose: () => void; onReload: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  const assigned = new Set(team.members.map((one) => one.id));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (await send('PUT', `/api/projects/${id}/members`, { version: team.version, members: new FormData(event.currentTarget).getAll('member') })) onDone();
  }
  return (
    <Sheet open title="Personas de la obra" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit}>
        {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.fields.members ?? problem.message}</Alert>}
        <fieldset className="cc-choices">
          <legend>¿Quién trabaja en ella?</legend>
          {[...team.members, ...team.available!].map((one) => (
            <label key={one.id} className="cc-choice"><input type="checkbox" name="member" value={one.id} defaultChecked={assigned.has(one.id)} /><span>{nameOf(one)}<span className="cc-note cc-block">{detailOf(one)}</span></span></label>
          ))}
        </fieldset>
        <p className="cc-note">Un gerente o residente deja de ver la obra en cuanto lo quitas. El administrador y el contador ven todas.</p>
        <Button type="submit" busy={busy}>Guardar</Button>
      </form>
    </Sheet>
  );
}
