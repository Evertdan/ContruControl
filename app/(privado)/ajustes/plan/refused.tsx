'use client';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { Problem } from '@/components/use-send';

/** The server answered no: the same request would get the same answer, and what is shown may be old. */
export const isRefused = (problem?: Problem) => ['INVALID_TRANSITION', 'IDEMPOTENCY_CONFLICT', 'VALIDATION_FAILED'].includes(problem?.code ?? '');

/** What the server refused, and how to see what there is now. */
export function Refused({ problem, onReload }: { problem: Problem; onReload: () => void }) {
  return <Alert tone="error" action={isRefused(problem) && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{[problem.message, ...Object.values(problem.fields)].join(' ')}</Alert>;
}
