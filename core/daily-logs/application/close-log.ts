import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { formatDay } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { findLog, insertNote, markClosed, type SavedLog } from '@/db/daily-logs';
import { nextFolio } from '@/db/folios';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields, text } from '@/lib/server/fields';
import { closeProblem, logTypes, type LogType } from '../domain/daily-log';
import { findVisible } from './daily-logs';

/** Closes a log for ever, with its folio and the time of the server. Closing it again changes nothing. */
export async function closeLog(person: AuthContext, id: string, db: Database = database()): Promise<SavedLog> {
  authorize(person, 'daily_log.close');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const log = await findVisible(tx, person, id, true);
    if (log.status === 'closed') return log;
    const problem = closeProblem(log.entries);
    if (problem) throw new AppError('VALIDATION_FAILED', problem, { entries: problem });
    const { today } = await companyDays(tx, organizationId, null);
    const folio = await nextFolio(tx, organizationId, 'dailyLog', today);
    await markClosed(tx, log.id, userId, folio);
    await recordChange(tx, {
      organizationId, userId, projectId: log.project_id, action: 'daily_log.close', entityType: 'daily_log', entityId: log.id,
      summary: `Cerró la bitácora ${folio} del ${formatDay(log.log_date)}.`, before: { status: 'draft' }, after: { status: 'closed', folio },
    });
    return (await findLog(tx, { id: log.id }))!;
  });
}

const capturedLog = z.strictObject({ id: z.uuid().toLowerCase(), project_id: z.uuid().toLowerCase(), type: z.enum(Object.keys(logTypes) as [LogType]), log_date: z.iso.date() });
type CapturedLog = z.infer<typeof capturedLog>;
/** A phone without a signal does not know that its daily log joined the one of another person. */
const idOnServer = (tx: Transaction, { id, project_id, type, log_date }: CapturedLog) =>
  findLog(tx, { id }).then(async (own) => own?.id ?? (type === 'daily' ? (await findLog(tx, { projectId: project_id, date: log_date }))?.id : undefined) ?? id);

/** What a phone closed without a signal. */
export const closeCaptured = (person: AuthContext, input: unknown, db: Database) =>
  withOrganization(db, person.organizationId, async (tx) => closeLog(person, await idOnServer(tx, readFields(capturedLog, input, 'Revisa la bitácora.')), tx as unknown as Database));

const captured = z.strictObject({ id: z.uuid().toLowerCase(), body: text(2000).min(3, 'Escribe al menos 3 letras.') });

/** Clarifies a closed log. The log itself stays as it was. */
export async function addNote(person: AuthContext, logId: string, input: unknown, db: Database = database()): Promise<{ record: SavedLog; created: boolean }> {
  authorize(person, 'daily_log.create');
  const note = readFields(captured, input, 'Revisa la nota.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const log = await findVisible(tx, person, logId, true);
    if (log.status !== 'closed') throw new AppError('INVALID_TRANSITION', 'Esta bitácora sigue abierta. Cámbiala directamente.', undefined, log);
    if (!(await insertNote(tx, { organizationId, userId }, log.id, note))) {
      const before = log.notes.find((one) => one.id === note.id);
      if (before?.body !== note.body || before.created_by !== userId) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esta nota ya se guardó con otro texto.');
      return { record: log, created: false };
    }
    await recordChange(tx, {
      organizationId, userId, projectId: log.project_id, action: 'daily_log.create', entityType: 'daily_log', entityId: log.id,
      summary: `Agregó una nota aclaratoria a la bitácora ${log.folio}.`, after: { note: note.body },
    });
    return { record: (await findLog(tx, { id: log.id }))!, created: true };
  });
}

/** A note that a phone wrote without a signal. */
export const noteCaptured = (person: AuthContext, input: unknown, db: Database) => {
  const { log, ...note } = readFields(z.looseObject({ log: capturedLog }), input, 'Revisa la nota.');
  return withOrganization(db, person.organizationId, async (tx) => addNote(person, await idOnServer(tx, log), note, tx as unknown as Database));
};
