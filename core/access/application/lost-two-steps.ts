// The command of support runs this file without the bundler: everything that it imports is relative, with its extension.
import { formatDay, todayIn } from '../../shared/dates.ts';
import { AppError } from '../../shared/errors.ts';
import { database, type Database } from '../../../db/client.ts';
import { addRemoval, applyRemoval, cancelRemovals, dueRemovals, findAccount, lockUntold, markTold, untoldRemovals, waitingRemovals } from '../../../db/two-steps.ts';
import { sendMail } from '../../../lib/server/mail.ts';
import { reportError } from '../../../lib/server/monitor.ts';

const timezone = 'America/Mexico_City';
const clock = new Intl.DateTimeFormat('es-MX', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** `4 ene 2027 a las 10:30 (hora del centro de México)`. */
export const momentOf = (at: string): string => `${formatDay(todayIn(timezone, new Date(at)))} a las ${clock.format(new Date(at))} (hora del centro de México)`;

/** The address of the links. The command does not start with the app, so nobody checked it: a wrong one would send people to another site. */
function siteOf(): string {
  const { APP_URL = '' } = process.env;
  const { protocol, hostname } = URL.canParse(APP_URL) ? new URL(APP_URL) : { protocol: '', hostname: '' };
  if (protocol === 'https:' || (protocol === 'http:' && hostname === 'localhost')) return APP_URL;
  throw new AppError('INVALID_TRANSITION', 'APP_URL falta o no es una dirección https. No se guardó ni se envió nada.');
}

async function accountOf(db: Pick<Database, 'execute'>, email: string) {
  const account = await findAccount(db, email.trim().toLowerCase());
  if (!account) throw new AppError('NOT_FOUND', 'No hay ninguna cuenta con ese correo.');
  return account;
}

/** After support checked who is asking. It only counts if its email left, and asking again neither writes nor waits again. */
export async function requestRemoval(email: string, db: Database = database(), send = sendMail): Promise<{ is_new: boolean; due_at: string }> {
  const site = siteOf();
  return db.transaction(async (tx) => {
    const { user_id, two_factor_id, mailbox } = await accountOf(tx, email);
    if (!two_factor_id) throw new AppError('INVALID_TRANSITION', 'Esa cuenta no tiene activa la verificación en dos pasos.');
    const is_new = await addRemoval(tx, user_id, two_factor_id);
    const due_at = (await waitingRemovals(tx, user_id))[0]?.due_at;
    if (!due_at) throw new AppError('INVALID_TRANSITION', 'La solicitud acaba de cambiar. Revisa la lista.');
    if (is_new) await send({
      to: mailbox, subject: 'Soporte va a quitar los dos pasos de tu cuenta',
      text: [
        'Alguien pidió a soporte quitar la verificación en dos pasos de tu cuenta de ContruControl, porque perdió su teléfono y sus códigos de recuperación.',
        `Se quitará a partir del ${momentOf(due_at)}. Desde entonces entrarás solo con tu contraseña.`,
        `Si no fuiste tú, detenla antes de esa hora: entra a ${site} con tu contraseña y el código de tu aplicación o un código de recuperación, y se cancela sola. También puedes escribir a soporte. Después cambia tu contraseña.`,
      ].join('\n\n'),
    });
    return { is_new, due_at };
  });
}

export async function cancelRemoval(email: string, db: Database = database()): Promise<void> {
  const { user_id } = await accountOf(db, email);
  if (!(await cancelRemovals(db, user_id))) throw new AppError('NOT_FOUND', 'Esa cuenta no tiene ninguna solicitud pendiente.');
}

export const listRemovals = (db: Database = database()): Promise<{ email: string; due_at: string }[]> => waitingRemovals(db);

/** Applies the ones whose 72 hours ended, each one once, and then writes to each person. An email that does not leave is tried again in the next turn. */
export async function applyRemovals(db: Database = database(), send = sendMail): Promise<void> {
  const site = siteOf();
  for (const id of await dueRemovals(db)) await db.transaction((tx) => applyRemoval(tx, id)).catch(reportError);
  for (const id of await untoldRemovals(db)) {
    await db.transaction(async (tx) => {
      const mailbox = await lockUntold(tx, id);
      if (!mailbox) return; // another turn is writing it
      await send({
        to: mailbox, subject: 'Soporte quitó los dos pasos de tu cuenta',
        text: `Terminó la espera de 72 horas y quitamos la verificación en dos pasos de tu cuenta de ContruControl. Ahora entras solo con tu contraseña.\n\nActívala otra vez en Ajustes, en Seguridad. Si no lo pediste, cambia tu contraseña y escribe a soporte.\n\n${site}`,
      });
      await markTold(tx, id);
    }).catch(reportError);
  }
}

/** With the server, each quarter of an hour. Two turns at once do no harm. */
export function applyOften(): void {
  setInterval(() => void applyRemovals().catch(reportError), 900_000).unref();
}
