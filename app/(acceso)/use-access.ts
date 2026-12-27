'use client';
import { useSyncExternalStore } from 'react';
import { useSend } from '@/components/use-send';

/** Sends one step of the access. Gives the next screen, or nothing when there is something to correct. */
export function useAccess(action: string) {
  const { send, ...state } = useSend();
  return { ...state, send: async (body: object) => (await send<{ next: string }>('POST', `/api/auth/${action}`, body))?.next };
}

const KEY = 'cc-access-email';
/** The email goes from one screen to the next in this tab, never in the address. */
export function rememberEmail(email: string): void {
  try { sessionStorage.setItem(KEY, email); } catch { /* the next screen asks for it */ }
}
function rememberedEmail(): string {
  try { return sessionStorage.getItem(KEY) ?? ''; } catch { return ''; }
}
const never = () => () => {};
/** Undefined while the page loads, and empty when nobody wrote it in this tab. */
export const useRememberedEmail = (): string | undefined => useSyncExternalStore(never, rememberedEmail, () => undefined);

const INVITATION = 'cc-invitation';
/** Who has to enter first comes back to the invitation of this tab. */
export function rememberInvitation(token: string): void {
  try { sessionStorage.setItem(INVITATION, token); } catch { /* the link of the email still works */ }
}
export function forgetInvitation(): void {
  try { sessionStorage.removeItem(INVITATION); } catch { /* nothing was saved */ }
}
/** Where to go after entering. */
export function afterEntering(): string {
  try {
    const token = sessionStorage.getItem(INVITATION);
    return token ? `/invitacion/${encodeURIComponent(token)}` : '/inicio';
  } catch { return '/inicio'; }
}
