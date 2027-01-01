import { z } from 'zod';
import { stayWithinPlan } from '@/core/billing/application/subscription';
import { AppError } from '@/core/shared/errors';
import { authorize, permissions, type Role } from '@/core/shared/permissions';
import { findCompany } from '@/db/access';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { cancelInvitation, findByEmail, insertInvitation, listTeam, lockPending, saveLink, setProjects, withTwoSteps, type TeamMember } from '@/db/team';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { sendMail } from '@/lib/server/mail';
import { reportError } from '@/lib/server/monitor';
import { createLimit } from '@/lib/server/rate-limit';
import { newShareToken } from '@/lib/server/share-token';
import { emailFields } from './account-input.ts';
import type { AuthContext } from './get-auth-context.ts';

const INVITATION_DAYS = 7;
export const roleNames: Record<Role, string> = { admin: 'Admin', manager: 'Gerente', resident: 'Residente', accountant: 'Contador' };
export const roleField = z.enum(['admin', 'manager', 'resident', 'accountant'], 'Elige un rol.');
const fields = emailFields.extend({
  role: roleField,
  project_ids: z.array(z.uuid().toLowerCase(), 'Elige las obras.').max(200).default([]).transform((ids) => [...new Set(ids)].sort()),
});
/** Nobody can fill a mailbox with invitations, nor use the app to write to strangers. */
const limits = { again: createLimit(1, 60_000), company: createLimit(50, 86_400_000) };

/** Who sees every project is not assigned to any. */
export const projectsOf = (role: Role, ids: string[]): string[] => (permissions['project.read'][role] === 'organization' ? [] : ids);
const isId = (id: string) => z.uuid().safeParse(id).success;
const missing = () => new AppError('NOT_FOUND', 'Esta invitación ya no está pendiente.');
const shown = (person: AuthContext, { user_id, ...member }: TeamMember) => ({ ...member, is_me: user_id === person.userId });
const changed = (tx: Transaction, { organizationId, userId }: AuthContext, summary: string) =>
  recordChange(tx, { organizationId, userId, action: 'team.manage', entityType: 'organization', entityId: organizationId, summary });

export async function getTeam(person: AuthContext, db: Database = database()) {
  authorize(person, 'organization.read');
  return withOrganization(db, person.organizationId, async (tx) => {
    const protectedOnes = permissions['team.manage'][person.role] && (await withTwoSteps(tx));
    return { items: (await listTeam(tx)).map((one) => ({ ...shown(person, one), user_id: one.user_id, ...(protectedOnes && { has_two_steps: protectedOnes.has(one.id) }) })) }; // the activity is asked by person
  });
}

/** The emails that are leaving now. In memory, like the limits: the app is one process. */
const inFlight = new Set<string>();

/**
 * Writes the email and only then saves its link: what the base says was sent has left, and the previous link works until then.
 * The invitation is already saved, so a failure is told to the Admin, who can send it again.
 */
async function write(person: AuthContext, member: TeamMember, db: Database) {
  const { id, email, role, version } = member;
  const { organizationId } = person;
  const { name } = await findCompany(db, organizationId);
  const { token, hash } = newShareToken(organizationId);
  const text = [
    `${name} te invita a trabajar en ContruControl como ${roleNames[role]}.`,
    `Entra o crea tu cuenta con este mismo correo para aceptar:\n${process.env.APP_URL}/invitacion/${token}`,
    `El enlace funciona ${INVITATION_DAYS} días. Si no esperabas esta invitación, ignora este correo.`,
  ].join('\n\n');
  const sending = `${id} ${version}`;
  if (inFlight.has(sending)) throw new AppError('RATE_LIMITED', 'Esta invitación se está enviando. Espera un momento.');
  inFlight.add(sending);
  const hasLeft = await sendMail({ to: email, subject: `${name} te invita a ContruControl`, text }).then(() => true, (error) => (reportError(error), false)).finally(() => inFlight.delete(sending));
  return withOrganization(db, organizationId, async (tx) => {
    const email_sent = hasLeft && (await saveLink(tx, member, hash, INVITATION_DAYS));
    const now = (await listTeam(tx, id))[0];
    if (!now) throw missing(); // somebody cancelled it meanwhile
    return { member: shown(person, now), email_sent };
  });
}

/** Asking for the same invitation again writes no other email, unless the first one did not leave or expired. */
export async function invite(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'team.manage');
  const { email, role, project_ids } = readFields(fields, input, 'Revisa los datos de la invitación.');
  const projects = projectsOf(role, project_ids);
  const { organizationId } = person;
  const { member, created, isSent } = await withOrganization(db, organizationId, async (tx) => {
    const id = await insertInvitation(tx, person, { email, role });
    if (!id) {
      const known = (await findByEmail(tx, email))!;
      if (known.status === 'pending' && known.role === role && String(known.project_ids) === String(projects)) {
        const isSent = Boolean((await lockPending(tx, known.id))?.has_link);
        if (!isSent) limits.company(organizationId);
        return { member: known, created: false, isSent };
      }
      throw new AppError('VALIDATION_FAILED', 'Revisa los datos de la invitación.', { email: known.status === 'active' ? 'Esta persona ya está en tu equipo.' : 'Este correo ya tiene una invitación. Cancélala para cambiarla.' });
    }
    if (!(await setProjects(tx, person, id, projects))) throw new AppError('VALIDATION_FAILED', 'Revisa los datos de la invitación.', { project_ids: 'Una de las obras ya no existe.' });
    await stayWithinPlan(tx, organizationId, 'users');
    limits.company(organizationId);
    await changed(tx, person, `Invitó a ${email} como ${roleNames[role]}.`);
    return { member: (await listTeam(tx, id))[0]!, created: true, isSent: false };
  });
  return { created, ...(isSent ? { member: shown(person, member), email_sent: true } : await write(person, member, db)) };
}

/** Another email with another link: the previous one stops working. */
export async function resendInvitation(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'team.manage');
  const { organizationId } = person;
  const member = await withOrganization(db, organizationId, async (tx) => {
    if (!isId(id) || !(await lockPending(tx, id))) throw missing();
    limits.again(id);
    limits.company(organizationId);
    const one = (await listTeam(tx, id))[0]!;
    await changed(tx, person, `Reenvió la invitación de ${one.email}.`);
    return one;
  });
  return write(person, member, db);
}

export async function cancel(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'team.manage');
  return withOrganization(db, person.organizationId, async (tx) => {
    const done = isId(id) ? await cancelInvitation(tx, id) : undefined;
    if (!done) throw missing();
    if (done.again) return;
    await setProjects(tx, person, id, []);
    await changed(tx, person, `Canceló la invitación de ${done.email}.`);
  });
}
