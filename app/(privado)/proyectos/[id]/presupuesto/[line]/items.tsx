'use client';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { LoadMore } from '@/components/ui/load-more';
import { useList } from '@/components/use-list';
import { measure } from '@/core/shared/measure';
import { permissions } from '@/core/shared/permissions';
import { type Item, ItemForm } from '../item-form';
import { money } from '../line';

type Line = { id: string; name: string };

/** What has to be built in a line of the budget, and what it is expected to cost. */
export function Items({ project, line, onChanged }: { project: string; line: Line; onChanged: () => void }) {
  const { organization } = useMember();
  const { status, rows, reload, next } = useList<Item>(`/api/projects/${project}/budget-items`, { category_id: line.id });
  const [open, setOpen] = useState<Item | 'new'>();
  const [notice, setNotice] = useState<string>();
  const canEdit = Boolean(permissions['budget.update'][organization.role]);
  function done(text: string) {
    setOpen(undefined);
    setNotice(text);
    reload();
    onChanged();
  }
  const shown = (one: Item) => (
    <><span className="cc-grow"><strong>{one.name}</strong><span className="cc-note cc-block">{`${measure(one.quantity, one.unit)} × ${money(one.unit_cost_cents)}`}</span></span><span>{money(one.total_cost_cents)}</span></>
  );
  return (
    <section className="cc-card cc-section" aria-labelledby="items">
      <h2 id="items">Conceptos</h2>
      {notice && <Alert tone="success">{notice}</Alert>}
      {status === undefined && <LoadingList label="Cargando los conceptos" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar los conceptos" onRetry={reload} />}
      {rows?.length === 0 && <p className="cc-note">Aún no hay conceptos en esta partida.</p>}
      {rows && rows.length > 0 && <ul className="cc-choices">{rows.map((one) => <li key={one.id}>{canEdit ? <button type="button" className="cc-choice" onClick={() => setOpen(one)}>{shown(one)}</button> : <div className="cc-choice">{shown(one)}</div>}</li>)}</ul>}
      {next.isLeft && <LoadMore {...next} />}
      {canEdit && <Button variant="secondary" onClick={() => setOpen('new')}>Agregar concepto</Button>}
      {open && <ItemForm project={project} lines={[line]} {...(open !== 'new' && { item: open })} onClose={() => setOpen(undefined)} onDone={done} />}
    </section>
  );
}
