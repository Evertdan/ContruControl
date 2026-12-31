import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, type Action } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { estimatedMoney, estimates, fixContent, reopenEstimate, setEstimateStatus, signaturesOf, type EstimateStatus, type SavedEstimate } from '@/db/estimates';
import { nextFolio } from '@/db/folios';
import { addEstimateAccount, cancelEstimateAccount, collectedAdvance } from '@/db/receivables';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields, text } from '@/lib/server/fields';
import { isAllEstimated, lockEstimate, shown, type Estimate } from './estimates';

const version = z.int().positive();
export const reason = text(500).min(3, 'Escribe el motivo, de al menos 3 letras.');
const seen = z.strictObject({ version });
const answer = z.discriminatedUnion('decision', [z.strictObject({ version, decision: z.literal('approved') }), z.strictObject({ version, decision: z.literal('rejected'), reason })], 'Elige si se aprueba o se rechaza.');
const names: Record<EstimateStatus, string> = { draft: 'en borrador', sent: 'enviada', approved: 'aprobada', rejected: 'rechazada', paid: 'pagada', cancelled: 'cancelada' };

type Locked = Awaited<ReturnType<typeof lockEstimate>> & { tx: Transaction; author: { organizationId: string; userId: string } };
/** One step of an estimate: from which states it goes, and what it does. Asking again for a step already done changes nothing. */
type Step = { action: Action; version: number; from: EstimateStatus[]; isDone: (estimate: SavedEstimate) => boolean; run: (locked: Locked) => Promise<{ status: EstimateStatus; summary: string; reason?: string }> };

export async function move(person: AuthContext, asked: string, step: Step, db: Database): Promise<Estimate> {
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const locked = await lockEstimate(tx, person, asked);
    const { estimate, project } = locked;
    const now = async () => shown(tx, person, (await lockEstimate(tx, person, asked)).estimate);
    if (step.isDone(estimate)) return now();
    if (!step.from.includes(estimate.status)) throw new AppError('INVALID_TRANSITION', `Esta estimación está ${names[estimate.status]}. No se puede hacer este cambio.`, undefined, await now());
    if (estimate.version !== step.version) throw new AppError('VERSION_CONFLICT', estimates.messages.changed, undefined, await now());
    const { status, summary, reason: why } = await step.run({ ...locked, tx, author: { organizationId, userId } });
    await recordChange(tx, { organizationId, userId, projectId: project.id, action: step.action, entityType: 'estimate', entityId: estimate.id, summary, before: { status: estimate.status, reason: estimate.status_reason }, after: { status, reason: why ?? null } });
    return now();
  });
}

/** From here on nobody edits it. It takes its folio the first time, and keeps it if it goes back to draft. */
export async function sendEstimate(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Estimate> {
  authorize(person, 'estimate.send');
  return move(person, id, {
    action: 'estimate.send', ...readFields(seen, input, 'Vuelve a abrir la estimación.'), from: ['draft'], isDone: ({ status }) => status === 'sent',
    run: async ({ tx, estimate, project }) => {
      if (project.status !== 'active') throw new AppError('INVALID_TRANSITION', 'Esta obra está detenida. No se puede estimar.');
      // Cancelling a payment after the draft was saved leaves less advance to return.
      const { amortized } = await estimatedMoney(tx, project.id, estimate.id);
      const left = (await collectedAdvance(tx, project.id)) - amortized - BigInt(estimate.amortization_cents);
      if (BigInt(estimate.amortization_cents) > 0n && left < 0n) throw new AppError('INVALID_TRANSITION', 'El anticipo cobrado cambió y ya no alcanza para lo que amortiza esta estimación. Edítala y guárdala de nuevo.');
      // And collecting it later leaves some that no other estimate would return.
      if (left > 0n && estimate.amortization_cents < estimate.subtotal_cents && (await isAllEstimated(tx, project))) throw new AppError('INVALID_TRANSITION', 'Ya no queda avance por estimar y hay anticipo por descontar. Edítala y guárdala de nuevo para descontarlo.');
      const folio = estimate.folio ?? (await nextFolio(tx, person.organizationId, 'estimate', (await companyDays(tx, person.organizationId, null)).today));
      await setEstimateStatus(tx, estimate.id, { status: 'sent', reason: null, folio });
      await fixContent(tx, estimate.id);
      return { status: 'sent', summary: `Envió la estimación ${folio}.` };
    },
  }, db);
}

/** What the client answered. An approved one needs both signatures or the paper, and opens a single account to collect. */
export async function decideEstimate(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Estimate> {
  authorize(person, 'estimate.review');
  const asked = readFields(answer, input, 'Revisa la respuesta del cliente.');
  return move(person, id, {
    action: 'estimate.review', version: asked.version, from: ['sent'],
    isDone: ({ status, status_reason }) => (asked.decision === 'approved' ? status === 'approved' || status === 'paid' : status === 'rejected' && status_reason === asked.reason),
    run: async ({ tx, estimate, author }) => {
      if (asked.decision === 'rejected') {
        await setEstimateStatus(tx, estimate.id, { status: 'rejected', reason: asked.reason });
        return { status: 'rejected', summary: `Rechazó la estimación ${estimate.folio}.`, reason: asked.reason };
      }
      if (!estimate.signed_pdf_file_id && (await signaturesOf(tx, estimate.id)).length < 2) throw new AppError('INVALID_TRANSITION', 'Faltan firmas. Firman el cliente y el contratista, o un administrador sube el documento firmado en papel.');
      // The advance paid all of it: there is nothing to collect.
      const status = estimate.total_cents === 0 ? 'paid' : 'approved';
      await setEstimateStatus(tx, estimate.id, { status, reason: null });
      if (status === 'approved') {
        const account = await addEstimateAccount(tx, author, estimate.id);
        await recordChange(tx, { ...author, projectId: estimate.project_id, action: 'income.create', entityType: 'receivable', entityId: account, summary: `Creó la cuenta por cobrar de la estimación ${estimate.folio}.` });
      }
      return { status, summary: `Aprobó la estimación ${estimate.folio}.` };
    },
  }, db);
}

/** Back to draft, to correct it. Whoever signed has to sign again. */
export async function reopen(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Estimate> {
  authorize(person, 'estimate.send');
  return move(person, id, {
    action: 'estimate.send', ...readFields(seen, input, 'Vuelve a abrir la estimación.'), from: ['sent', 'rejected'], isDone: ({ status }) => status === 'draft',
    run: async ({ tx, estimate }) => {
      await reopenEstimate(tx, estimate.id);
      return { status: 'draft', summary: `Regresó a borrador la estimación ${estimate.folio}.` };
    },
  }, db);
}

const cancellation = z.strictObject({ version, reason });
/** It gives back the progress and the advance that it took. What was already collected has to be cancelled first. */
export async function cancelEstimate(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Estimate> {
  authorize(person, 'estimate.review');
  const asked = readFields(cancellation, input, 'Revisa el motivo.');
  return move(person, id, {
    action: 'estimate.review', version: asked.version, from: ['draft', 'sent', 'rejected', 'approved', 'paid'], isDone: ({ status, status_reason }) => status === 'cancelled' && status_reason === asked.reason,
    run: async ({ tx, estimate, project }) => {
      const hasAccount = ['approved', 'paid'].includes(estimate.status) && estimate.total_cents > 0;
      if (hasAccount && !(await cancelEstimateAccount(tx, estimate.id))) throw new AppError('INVALID_TRANSITION', 'Esta estimación ya tiene cobros. Cancela primero el cobro.');
      await setEstimateStatus(tx, estimate.id, { status: 'cancelled', reason: asked.reason });
      return { status: 'cancelled', summary: estimate.folio ? `Canceló la estimación ${estimate.folio}.` : `Canceló un borrador de estimación de ${project.name}.`, reason: asked.reason };
    },
  }, db);
}
