import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { addSignature, estimates, fixContent, setSignedDocument, signaturesOf } from '@/db/estimates';
import { findFile, isUsedElsewhere } from '@/db/files';
import { lockOperation } from '@/db/sync';
import { addTask } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields, requiredText } from '@/lib/server/fields';
import { lockEstimate, shown, type Estimate } from './estimates';

const version = z.int().positive();
const drawn = z.strictObject({ version, party: z.enum(['client', 'contractor'], 'Elige quién firma.'), signer_name: requiredText(120), signature_file_id: z.uuid('Falta la firma.').toLowerCase() });
const paper = z.strictObject({ version, signed_document_file_id: z.uuid('Falta el documento.').toLowerCase() });
const parties = { client: 'el cliente', contractor: 'el contratista' };

/** A file that this person just uploaded and that is of no other record. */
async function checkFile(tx: Transaction, person: AuthContext, fileId: string, isGood: (type: string) => boolean, use: { type: 'estimate_signature' | 'estimate_document'; id: string }): Promise<boolean> {
  // Two estimates could take the same file at once.
  await lockOperation(tx, `file ${fileId}`);
  const file = await findFile(tx, fileId);
  return file?.status === 'ready' && isGood(file.type) && file.createdBy === person.userId && !(await isUsedElsewhere(tx, fileId, use));
}

/**
 * Signs an estimate that was sent, on the screen or, for an admin, with the document signed on paper.
 * What they sign was kept when it was sent, so both parties sign what they saw.
 */
export async function signEstimate(person: AuthContext, asked: string, input: unknown, db: Database = database()): Promise<Estimate> {
  const isPaper = typeof input === 'object' && input !== null && 'signed_document_file_id' in input;
  authorize(person, isPaper ? 'estimate.sign_paper' : 'estimate.send');
  const invalid = 'Revisa la firma.';
  const wanted = isPaper ? { document: readFields(paper, input, invalid) } : { signature: readFields(drawn, input, invalid) };
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const { estimate, project } = await lockEstimate(tx, person, asked);
    const { id, folio } = estimate;
    const signed = await signaturesOf(tx, id);
    const now = async () => shown(tx, person, (await lockEstimate(tx, person, id)).estimate);
    const saved = wanted.signature && signed.find(({ party }) => party === wanted.signature.party);
    // The answer was lost and it is asked again.
    if (saved && saved.signature_file_id === wanted.signature!.signature_file_id && saved.signer_name === wanted.signature!.signer_name) return now();
    if (wanted.document && estimate.signed_pdf_file_id === wanted.document.signed_document_file_id) return now();
    if (estimate.status !== 'sent') throw new AppError('INVALID_TRANSITION', 'Solo se firma una estimación enviada.', undefined, await now());
    if (wanted.document && estimate.signed_pdf_file_id) throw new AppError('INVALID_TRANSITION', 'Ya se subió el documento firmado. Para cambiarlo, regresa la estimación a borrador.', undefined, await now());
    if (saved) throw new AppError('INVALID_TRANSITION', `Ya firmó ${parties[saved.party]}. Para cambiar la firma, regresa la estimación a borrador.`, undefined, await now());
    if ((wanted.signature ?? wanted.document)!.version !== estimate.version) throw new AppError('VERSION_CONFLICT', estimates.messages.changed, undefined, await now());

    const change = { organizationId, userId, projectId: project.id, action: isPaper ? 'estimate.sign_paper' : 'estimate.send', entityType: 'estimate', entityId: id } as const;
    if (wanted.signature) {
      const { party, signer_name, signature_file_id } = wanted.signature;
      if (!(await checkFile(tx, person, signature_file_id, (type) => type === 'image/png', { type: 'estimate_signature', id: crypto.randomUUID() }))) throw new AppError('VALIDATION_FAILED', invalid, { signature_file_id: 'La firma no se terminó de guardar. Firma de nuevo.' });
      await fixContent(tx, id);
      await addSignature(tx, person, id, wanted.signature);
      await recordChange(tx, { ...change, summary: `Guardó la firma de ${signer_name}, ${parties[party]}, en la estimación ${folio}.`, after: { party, signer_name, signature_file_id } });
    } else {
      const { signed_document_file_id: fileId } = wanted.document!;
      if (!(await checkFile(tx, person, fileId, (type) => type === 'application/pdf' || type.startsWith('image/'), { type: 'estimate_document', id }))) throw new AppError('VALIDATION_FAILED', invalid, { signed_document_file_id: 'El documento no se terminó de guardar. Súbelo de nuevo.' });
      await fixContent(tx, id);
      await setSignedDocument(tx, id, fileId);
      await recordChange(tx, { ...change, summary: `Subió firmada en papel la estimación ${folio}.`, before: { signed_document_file_id: estimate.signed_pdf_file_id }, after: { signed_document_file_id: fileId } });
    }
    await addTask(tx, 'estimate.pdf', { organizationId, estimateId: id });
    return now();
  });
}
