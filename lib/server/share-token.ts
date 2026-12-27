import { createHash, randomBytes } from 'node:crypto';

/** Only this is saved: with the database alone nobody can open a link. */
export const hashSecret = (secret: string): string => createHash('sha256').update(secret).digest('hex');

/** `<company>.<secret>`. The company comes first because the database needs it before looking for the link. */
export function newShareToken(organizationId: string): { token: string; hash: string } {
  const secret = randomBytes(32).toString('base64url');
  return { token: `${Buffer.from(organizationId.replaceAll('-', ''), 'hex').toString('base64url')}.${secret}`, hash: hashSecret(secret) };
}

export function readShareToken(token: string): { organizationId: string; hash: string } | undefined {
  const [, company, secret] = /^([\w-]{22})\.([\w-]{43})$/.exec(token) ?? [];
  if (!company || !secret) return undefined;
  const hex = Buffer.from(company, 'base64url').toString('hex');
  return { organizationId: hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), hash: hashSecret(secret) };
}
