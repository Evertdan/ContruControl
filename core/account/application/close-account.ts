import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { watchAll } from '@/core/notifications/application/watch';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { closingDays, dueToErase, eraseOrganization, findClosing, setClosing } from '@/db/account';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { withContext } from '@/lib/server/log';
import { reportError } from '@/lib/server/monitor';

const help = 'Escribe el nombre de la empresa como aparece en tu cuenta.';
const unsure = 'Confirma que ya descargaste lo que debes conservar.';
const input = z.strictObject({ name: z.string(help).trim(), has_downloaded: z.literal(true, unsure) });
const plain = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');
export type ClosingDate = { closes_at: string | null };

/** Asks to erase the company in 30 days. Asking again does not move the date. */
export async function closeAccount(person: AuthContext, asked: unknown, db: Database = database()): Promise<ClosingDate> {
  authorize(person, 'organization.close');
  const { name } = readFields(input, asked, 'Confirma el cierre de la cuenta.');
  const { organizationId, userId } = person;
  const answer = await withOrganization(db, organizationId, async (tx) => {
    const company = await findClosing(tx, organizationId, true);
    if (plain(name) !== plain(company.name)) throw new AppError('VALIDATION_FAILED', 'Confirma el cierre de la cuenta.', { name: help });
    if (company.closes_at) return { closes_at: company.closes_at };
    await setClosing(tx, organizationId, userId);
    await recordChange(tx, { organizationId, userId, action: 'organization.close', entityType: 'organization', entityId: organizationId, summary: `Pidió cerrar la cuenta y confirmó que ya descargó lo que debe conservar. En ${closingDays} días se borran todos los datos.` });
    return { closes_at: (await findClosing(tx, organizationId)).closes_at };
  });
  await watchAll(db, [organizationId]); // tells the admins now; if it fails, the next round does
  return answer;
}

/** Off until a lawyer confirms how long the data must be kept. */
const isErasing = () => process.env.ERASE_CLOSED_ACCOUNTS === 'on';

/** Until the last day. Later, the erasing may have started. */
export async function keepAccount(person: AuthContext, db: Database = database()): Promise<ClosingDate> {
  authorize(person, 'organization.close');
  const { organizationId, userId } = person;
  await withOrganization(db, organizationId, async (tx) => {
    const { closes_at, is_due } = await findClosing(tx, organizationId, true);
    if (is_due && isErasing()) throw new AppError('INVALID_TRANSITION', 'El plazo para conservar la cuenta terminó.');
    if (closes_at) {
      await setClosing(tx, organizationId, null);
      await recordChange(tx, { organizationId, userId, action: 'organization.close', entityType: 'organization', entityId: organizationId, summary: 'Canceló el cierre de la cuenta.' });
    }
  });
  await watchAll(db, [organizationId]); // the notices of the closing end with it
  return { closes_at: null };
}

/** The files go first: if something fails, the company is still there and the next hour finishes it. */
export async function eraseClosedAccounts({ db, storage } = fileServices()): Promise<void> {
  if (!isErasing()) return;
  for (const organizationId of await dueToErase(db)) {
    await withContext({ request_id: crypto.randomUUID(), route: 'account.erase', organization_id: organizationId }, async () => {
      try {
        // The files cannot come back, so everything is checked before them, waiting for whoever is changing their mind.
        if (!(await withOrganization(db, organizationId, (tx) => findClosing(tx, organizationId, true)))?.is_due) return;
        await storage.eraseAll(organizationId);
        await withOrganization(db, organizationId, (tx) => eraseOrganization(tx, organizationId));
        await storage.eraseAll(organizationId); // what was being uploaded in the meantime
      } catch (error) {
        reportError(error); // one company must not stop the others
      }
    });
  }
}
