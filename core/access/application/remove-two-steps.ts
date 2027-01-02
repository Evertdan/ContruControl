import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { notify } from '@/db/notifications';
import { lockMember, worksElsewhere } from '@/db/team';
import { addTask, type Tasks } from '@/db/tasks';
import { withOrganization } from '@/db/tenant';
import { findAddress, findTwoSteps, turnOff } from '@/db/two-steps';
import { sendMail } from '@/lib/server/mail';
import type { AuthContext } from './get-auth-context.ts';
import { confirmPassword } from './two-steps.ts';

const title = 'Te quitaron la verificación en dos pasos';
const body = 'Lo hizo un Admin de tu empresa. Desde ahora entras solo con tu contraseña. Puedes activarla otra vez en Ajustes, en Seguridad. Si no lo pediste, cambia tu contraseña y avisa a tu empresa.';

/**
 * For who lost the phone and the recovery codes: another Admin takes the two steps away, with their own password. The person is told by an email that nothing else stops.
 * The account is the same in every company, so an Admin does not weaken the one of somebody who also works in another.
 */
export async function removeTwoSteps(person: AuthContext, id: string, input: unknown, headers: Headers, db: Database = database()): Promise<void> {
  authorize(person, 'team.manage');
  await confirmPassword(person, input, headers);
  const { organizationId, userId } = person;
  await withOrganization(db, organizationId, async (tx) => {
    const { member, isAdmin } = z.uuid().safeParse(id).success ? await lockMember(tx, id, userId) : { member: undefined, isAdmin: true };
    if (!isAdmin) throw new AppError('FORBIDDEN', 'Ya no puedes cambiar a tu equipo.');
    if (!member?.user_id) throw new AppError('NOT_FOUND', 'Esta persona ya no está en tu equipo.');
    if (member.user_id === userId) throw new AppError('FORBIDDEN', 'Los tuyos se desactivan en Ajustes, en Seguridad.');
    if (!(await findTwoSteps(tx, member.user_id, true))?.is_on) throw new AppError('INVALID_TRANSITION', 'Esta persona no tiene activa la verificación en dos pasos.');
    if (await worksElsewhere(tx, member.user_id, organizationId)) throw new AppError('FORBIDDEN', 'No puedes quitarla porque esta cuenta no es solo de tu empresa. La persona debe pedirlo a soporte.');
    await turnOff(tx, member.user_id);
    await recordChange(tx, { organizationId, userId, action: 'team.manage', entityType: 'organization', entityId: organizationId, summary: `Quitó la verificación en dos pasos de ${member.email}.`, before: { two_steps: true }, after: { two_steps: false, person: id } });
    await addTask(tx, 'two-steps.mail', { userId: member.user_id });
    await notify(tx, { organizationId, userId: member.user_id, type: 'account', severity: 'critical', title, body, entityType: 'organization', entityId: organizationId, period: `two-steps:${randomUUID()}`, hasOwnMail: true });
  });
}

/** To the address that the account has now, also if the person left the company or read the notice. After a failure, the queue tries again. */
export async function sendTwoStepsMail({ userId }: Tasks['two-steps.mail'], db: Database = database()): Promise<void> {
  const to = await findAddress(db, userId);
  if (to) await sendMail({ to, subject: title, text: `${body}\n\n${process.env.APP_URL}` });
}
