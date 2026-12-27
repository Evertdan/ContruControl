import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { authorize } from '@/core/shared/permissions';
import { findPrintedEstimate, signaturesOf, signedContent, type PrintedEstimate } from '@/db/estimates';
import { addTaskOnce, type Tasks } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readLogo } from '@/lib/server/pdf';
import { drawEstimate, layout, type Signed } from './draw-estimate';
import { findVisibleEstimate } from './estimates';

type Printed = { estimate: PrintedEstimate; isSigned: boolean; signatures: (Signed & { signature_key: string })[] };
/** What was signed or, until then, what it says now. */
async function printed(tx: Transaction, id: string): Promise<Printed | undefined> {
  const fixed = await signedContent(tx, id);
  const estimate = fixed ?? (await findPrintedEstimate(tx, id));
  const signatures = (await signaturesOf(tx, id)).map(({ party, signer_name, signed_on, signed_time, signature_key }) => ({ party, signer_name, signed_on, signed_time, signature_key }));
  return estimate && { estimate, isSigned: Boolean(fixed), signatures };
}

/** The name says what is inside, so a change in the estimate, the project or the company never opens an old PDF. A new design does not draw a signed one again. */
const keyOf = (organizationId: string, id: string, { estimate, isSigned, signatures }: Printed) => `estimates/${organizationId}/${id}/${createHash('sha256').update(JSON.stringify([isSigned ? 'signed' : layout, estimate, signatures])).digest('hex')}`;

/** The address of the PDF, or nothing while the server draws it. It has the amounts, so a resident does not get it. */
export async function getEstimatePdf(person: AuthContext, asked: string, { db, storage } = fileServices()): Promise<string | undefined> {
  authorize(person, 'estimate.read');
  authorize(person, 'project.read_costs');
  const { organizationId } = person;
  const { id, paper } = await withOrganization(db, organizationId, async (tx) => {
    const { id } = await findVisibleEstimate(tx, person, asked);
    return { id, paper: (await printed(tx, id))! };
  });
  const key = keyOf(organizationId, id, paper);
  if (await storage.has(key)) return storage.downloadLink(key, 'application/pdf', `${paper.estimate.folio ?? 'Estimación en borrador'} ${paper.estimate.project_name}.pdf`);
  await withOrganization(db, organizationId, (tx) => addTaskOnce(tx, 'estimate.pdf', { organizationId, estimateId: id }, key));
  return undefined;
}

/** Draws the estimate as it is now. Doing it again writes the same file in the same place. */
export async function makeEstimatePdf({ organizationId, estimateId }: Tasks['estimate.pdf'], { db, storage } = fileServices()): Promise<void> {
  const paper = await withOrganization(db, organizationId, (tx) => printed(tx, estimateId));
  if (!paper) return;
  const key = keyOf(organizationId, estimateId, paper);
  if (paper.isSigned && (await storage.has(key))) return;
  const signatures = await Promise.all(paper.signatures.map(async (one) => {
    const bytes = await storage.read(one.signature_key, 10 * 1024 * 1024);
    if (!bytes) throw new Error('The file of a signature is not there');
    return { ...one, drawing: await sharp(bytes).resize(960, 320, { fit: 'inside', withoutEnlargement: true }).png().toBuffer() };
  }));
  await storage.write(key, await drawEstimate(paper.estimate, await readLogo(paper.estimate.company, storage), signatures), 'application/pdf');
}
