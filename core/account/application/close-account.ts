import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { findLatePayments, stopCharges, stopClosingCharges } from '@/core/billing/application/stop-and-review';
import { watchAll } from '@/core/notifications/application/watch';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { closingDays, dueToErase, eraseOrganization, filesToErase, markFilesErased, setClosing, startErasing } from '@/db/account';
import { recordChange } from '@/db/activity';
import { findAccount } from '@/db/billing';
import { database, type Database } from '@/db/client';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { withContext } from '@/lib/server/log';
import { reportError } from '@/lib/server/monitor';
import { type Closing, closingOf } from './closing';
import { isErasing, isSwitchOn } from './erasing';

const help = 'Escribe el nombre de la empresa como aparece en tu cuenta.';
const unsure = 'Confirma que ya descargaste lo que debes conservar.';
const input = z.strictObject({ name: z.string(help).trim(), has_downloaded: z.literal(true, unsure) });
const plain = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');
/** `erases_at` only when it is true: with the erasing off, or without knowing who asked, there is no date. */
export type ClosingState = { closes_at: string | null; erases_at: string | null; can_cancel: boolean; must_ask_again: boolean; is_erasing: boolean; /** Whether or not the erasing is still on. */ has_started: boolean };
const stateOf = ({ closes_at, erases_at, is_due, must_ask_again, has_started }: Closing): ClosingState => ({
  closes_at, erases_at: isErasing() ? erases_at : null, can_cancel: !has_started && !(is_due && isErasing()), must_ask_again, is_erasing: isErasing(), has_started,
});

export async function readClosing(person: AuthContext, db: Database = database()): Promise<ClosingState> {
  authorize(person, 'organization.read');
  return withOrganization(db, person.organizationId, async (tx) => stateOf(await closingOf(tx, person.organizationId)));
}

/** Asks to close the company in 30 days, and ends the charges of its plan, whether or not the erasing is on. Asking again does not move the date, except if nobody knows who asked before: then it starts again. */
export async function closeAccount(person: AuthContext, asked: unknown, db: Database = database()): Promise<ClosingState> {
  authorize(person, 'organization.close');
  const { name } = readFields(input, asked, 'Confirma el cierre de la cuenta.');
  const { organizationId, userId } = person;
  const answer = await withOrganization(db, organizationId, async (tx) => {
    const company = await closingOf(tx, organizationId, true);
    if (plain(name) !== plain(company.name)) throw new AppError('VALIDATION_FAILED', 'Confirma el cierre de la cuenta.', { name: help });
    if (company.closes_at && !company.must_ask_again) return stateOf(company);
    await setClosing(tx, organizationId, userId);
    const next = isErasing() ? `En ${closingDays} días se borran todos los datos.` : 'Los datos se conservan hasta un nuevo aviso.';
    await recordChange(tx, { organizationId, userId, action: 'organization.close', entityType: 'organization', entityId: organizationId, summary: `Pidió cerrar la cuenta y confirmó que ya descargó lo que debe conservar. ${next}` });
    return stateOf(await closingOf(tx, organizationId));
  });
  // Already saved: if the billing service does not answer, `eraseClosedAccounts` ends the charges within the hour.
  await stopCharges(organizationId, { userId }, db).catch(reportError);
  await watchAll(db, [organizationId]); // tells the admins now; if it fails, the next round does
  return answer;
}

/** Until the last day, or whenever they want while the erasing is off. Never once it began: the files may be gone. The plan stays cancelled: only its own screen makes it charge again. */
export async function keepAccount(person: AuthContext, db: Database = database()): Promise<ClosingState> {
  authorize(person, 'organization.close');
  const { organizationId, userId } = person;
  const answer = await withOrganization(db, organizationId, async (tx) => {
    const closing = await closingOf(tx, organizationId, true);
    if (closing.has_started) throw new AppError('INVALID_TRANSITION', 'El borrado de los datos ya empezó y no se puede cancelar.');
    if (closing.is_due && isErasing()) throw new AppError('INVALID_TRANSITION', 'El plazo para conservar la cuenta terminó.');
    if (closing.closes_at) {
      await setClosing(tx, organizationId, null);
      await recordChange(tx, { organizationId, userId, action: 'organization.close', entityType: 'organization', entityId: organizationId, summary: 'Canceló el cierre de la cuenta.' });
    }
    return stateOf(await closingOf(tx, organizationId));
  });
  await watchAll(db, [organizationId]); // the notices of the closing end with it
  return answer;
}

/**
 * Every hour. First it ends the charges of who is closing, also with the erasing off. A company whose plan could not be ended does not begin to be erased.
 * The files go first: if something fails, the company is still there and the next hour finishes it.
 */
export async function eraseClosedAccounts({ db, storage } = fileServices()): Promise<void> {
  await stopClosingCharges(db).catch(reportError);
  if (isSwitchOn() && !isErasing()) reportError(new Error('ERASE_CLOSED_ACCOUNTS is on, but the copy is incomplete: nothing is erased'));
  // One company must not stop the others.
  const each = async (ids: string[], work: (id: string) => Promise<void>) => {
    for (const id of ids) await withContext({ request_id: crypto.randomUUID(), route: 'account.erase', organization_id: id }, () => work(id).catch(reportError));
  };
  if (isErasing()) await each(await dueToErase(db), async (id) => {
    // What was paid lasts until the erasing can really begin: until then there may be notices to send.
    if (!(await withOrganization(db, id, (tx) => closingOf(tx, id))).is_due) return;
    await stopCharges(id, { isErasing: true }, db);
    // The files cannot come back, so everything is checked before them, waiting for whoever is changing their mind.
    const isStarted = await withOrganization(db, id, async (tx) => {
      if (!(await closingOf(tx, id, true)).is_due) return false;
      if ((await findAccount(tx, id))?.subscription_id) throw new Error('A company with a plan is not erased');
      await startErasing(tx, id);
      return true;
    });
    if (!isStarted) return;
    await storage.eraseAll(id);
    await withOrganization(db, id, (tx) => eraseOrganization(tx, id));
  });
  // What was being uploaded in the meantime, or could not be erased before: for a day, and until nothing is left.
  // It belongs to an erasing that already happened, so it does not depend on the switch.
  await each(await filesToErase(db), async (id) => {
    await storage.eraseAll(id);
    await findLatePayments(id, db); // if it fails, this company is not done and the next hour asks again
    await markFilesErased(db, id);
  });
}
