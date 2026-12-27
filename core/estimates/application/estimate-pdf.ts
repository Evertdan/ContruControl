import { createHash } from 'node:crypto';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { authorize } from '@/core/shared/permissions';
import { findPrintedEstimate, type PrintedEstimate } from '@/db/estimates';
import { addTaskOnce, type Tasks } from '@/db/tasks';
import { withOrganization } from '@/db/tenant';
import { readLogo } from '@/lib/server/pdf';
import { drawEstimate, layout } from './draw-estimate';
import { findVisibleEstimate } from './estimates';

/** The name says what is inside, so a change in the estimate, the project or the company never opens an old PDF. */
const keyOf = (organizationId: string, id: string, estimate: PrintedEstimate) => `estimates/${organizationId}/${id}/${createHash('sha256').update(JSON.stringify([layout, estimate])).digest('hex')}`;

/** The address of the PDF, or nothing while the server draws it. It has the amounts, so a resident does not get it. */
export async function getEstimatePdf(person: AuthContext, asked: string, { db, storage } = fileServices()): Promise<string | undefined> {
  authorize(person, 'estimate.read');
  authorize(person, 'project.read_costs');
  const { organizationId } = person;
  const { id, estimate } = await withOrganization(db, organizationId, async (tx) => {
    const { id } = await findVisibleEstimate(tx, person, asked);
    return { id, estimate: (await findPrintedEstimate(tx, id))! };
  });
  const key = keyOf(organizationId, id, estimate);
  if (await storage.has(key)) return storage.downloadLink(key, 'application/pdf', `${estimate.folio ?? 'Estimación en borrador'} ${estimate.project_name}.pdf`);
  await withOrganization(db, organizationId, (tx) => addTaskOnce(tx, 'estimate.pdf', { organizationId, estimateId: id }, key));
  return undefined;
}

/** Draws the estimate as it is now. Doing it again writes the same file in the same place. */
export async function makeEstimatePdf({ organizationId, estimateId }: Tasks['estimate.pdf'], { db, storage } = fileServices()): Promise<void> {
  const estimate = await withOrganization(db, organizationId, (tx) => findPrintedEstimate(tx, estimateId));
  if (!estimate) return;
  await storage.write(keyOf(organizationId, estimateId, estimate), await drawEstimate(estimate, await readLogo(estimate.company, storage)), 'application/pdf');
}
