'use client';
import { useState } from 'react';
import { goToSignIn } from './navigation/remembered';

export type Problem = { code?: string; message: string; fields: Record<string, string> };
const offline = 'Sin conexión. Conéctate a internet e intenta de nuevo.';
const failed = 'Algo falló de nuestro lado. Inténtalo de nuevo.';

/** Sends a change. Gives the answer, or nothing when there is something to correct: `problem` says what. */
export function useSend() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  async function send<Answer = object>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: object | File): Promise<Answer | undefined> {
    setBusy(true);
    setProblem(undefined);
    try {
      const answer = await fetch(url, { method, ...(body && (body instanceof File ? { body } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })), signal: AbortSignal.timeout(body instanceof File ? 60_000 : 20_000) });
      const content = answer.status === 204 ? {} : await answer.json();
      if (answer.ok) return content;
      if (content.error?.code === 'UNAUTHENTICATED') goToSignIn();
      setProblem({ code: content.error?.code, message: content.error?.message ?? failed, fields: content.error?.fields ?? {} });
    } catch {
      setProblem({ message: navigator.onLine ? failed : offline, fields: {} });
    } finally {
      setBusy(false);
    }
  }
  return { busy, problem, send, forget: () => setProblem(undefined) };
}
