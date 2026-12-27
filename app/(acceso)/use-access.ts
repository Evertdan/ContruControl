'use client';
import { useState, useSyncExternalStore } from 'react';

type Problem = { message: string; fields: Record<string, string> };
const offline = 'Sin conexión. Conéctate a internet e intenta de nuevo.';
const failed = 'Algo falló de nuestro lado. Inténtalo de nuevo.';

/** Sends one step of the access. Gives the next screen, or nothing when there is something to correct. */
export function useAccess(action: string) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  async function send(body: object): Promise<string | undefined> {
    setBusy(true);
    setProblem(undefined);
    try {
      const answer = await fetch(`/api/auth/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
      const { next, error } = await answer.json();
      if (answer.ok) return next;
      setProblem({ message: error?.message ?? failed, fields: error?.fields ?? {} });
    } catch {
      setProblem({ message: navigator.onLine ? failed : offline, fields: {} });
    } finally {
      setBusy(false);
    }
  }
  return { busy, problem, send, forget: () => setProblem(undefined) };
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
