'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** Breaks on purpose, to see app/error.tsx and come back from it. */
export function FailingScreen() {
  const [failed, setFailed] = useState(false);
  if (failed) throw new Error('A failure on purpose');
  return <Button variant="secondary" onClick={() => setFailed(true)}>Provocar un fallo</Button>;
}
