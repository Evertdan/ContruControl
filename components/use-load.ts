'use client';
import { useCallback, useEffect, useState } from 'react';
import { goToSignIn } from './navigation/remembered';

type Answer<Data> = { url: string; status: number; data?: Data };

/** What an address of the API answers. `status` is 0 without a signal, and undefined while it loads. */
export function useLoad<Data>(url: string) {
  const [answer, setAnswer] = useState<Answer<Data>>();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    const read = async (): Promise<Answer<Data>> => {
      const one = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      return { url, status: one.status, ...(one.ok && { data: await one.json() }) };
    };
    read().catch((): Answer<Data> => ({ url, status: 0 })).then((one) => { if (isCurrent) setAnswer(one); });
    return () => { isCurrent = false; };
  }, [url, tries]);
  const known = answer?.url === url ? answer : undefined;
  useEffect(() => { if (known?.status === 401) goToSignIn(); }, [known]);
  /** What was already there stays while the new answer arrives. */
  const reload = useCallback(() => {
    setAnswer((one) => (one?.data ? one : undefined));
    setTries((count) => count + 1);
  }, []);
  return { status: known?.status, data: known?.data, reload };
}
