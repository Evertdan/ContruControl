'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import type { Item, Template } from '../template-form';
import { TemplatePicture } from '../template-picture';

const quantity = ({ fixed_quantity, per_m2, per_level }: Item) =>
  [fixed_quantity !== '0' && `${fixed_quantity} fijo`, per_m2 !== '0' && `${per_m2} por m²`, per_level !== '0' && `${per_level} por nivel`].filter(Boolean).join(' + ');

export function TemplateDetail({ id }: { id: string }) {
  const { organization } = useMember();
  const { status, data: template, reload } = useLoad<Template>(`/api/quote-templates/${id}`);
  const { busy, problem, send } = useSend();
  const canWrite = Boolean(permissions['concept.write'][organization.role]);
  async function archive(action: 'archive' | 'unarchive') {
    if (await send('POST', `/api/quote-templates/${id}/${action}`)) reload();
  }
  const quote = template && canWrite && !template.archived_at && <Link className="cc-btn cc-btn--primary" href={`/cotizaciones/nueva?plantilla=${id}`}>Cotizar con esta plantilla</Link>;
  return (
    <Screen title={template?.name ?? 'Plantilla'} subtitle="Precios de costo, sin utilidad" back="/cotizaciones/plantillas" needs="concept.read" footer={quote} action={quote}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {status === undefined && <LoadingList label="Cargando la plantilla" />}
      {status === 404 && <Message title="No encontramos esta plantilla" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !template && <LoadProblem status={status} title="No pudimos cargar esta plantilla" onRetry={reload} />}
      {template?.archived_at && <Alert tone="info" action={canWrite && <Button variant="tertiary" busy={busy} onClick={() => archive('unarchive')}>Restaurar</Button>}>Esta plantilla está archivada.</Alert>}
      {template?.description && <p>{template.description}</p>}
      {template && (
        <div className="cc-company">
          <TemplatePicture name={template.name} />
          <section className="cc-card cc-company__main">
            <DataTable
              caption="Conceptos" rows={template.items} rowKey={(one) => one.concept_id} empty={null}
              columns={[
                { key: 'name', header: 'Concepto', cell: (one) => one.name },
                { key: 'category', header: 'Partida', cell: (one) => one.category },
                { key: 'quantity', header: 'Cantidad', cell: (one) => `${quantity(one)} (${one.unit})` },
                { key: 'cost', header: 'Costo', numeric: true, cell: (one) => formatMxn(BigInt(one.cost_cents)) },
              ]}
            />
          </section>
        </div>
      )}
      {template && canWrite && !template.archived_at && (
        <div className="cc-row">
          <Link className="cc-btn cc-btn--secondary" href={`/cotizaciones/plantillas/${id}/editar`}>Editar plantilla</Link>
          <Button variant="tertiary" busy={busy} onClick={() => archive('archive')}>Archivar</Button>
        </div>
      )}
    </Screen>
  );
}
