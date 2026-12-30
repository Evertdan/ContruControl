'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { ModuleMenu } from '@/components/navigation/module-menu';
import { roleNames } from '@/components/navigation/modules';
import { Screen } from '@/components/navigation/screen';
import { useOffline } from '@/components/offline/sync';
import { countWaiting } from '@/lib/offline/pending';

/** The modules that do not fit in the bar, and how much is missing to upload. */
export function Menu() {
  const { organization } = useMember();
  const { store, state } = useOffline();
  const [pending, setPending] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    if (store) countWaiting(store).then((total) => { if (isCurrent) setPending(total); }, () => {});
    return () => { isCurrent = false; };
  }, [store, state]);
  return (
    <Screen title="Más" subtitle={`${organization.name} · ${roleNames[organization.role]}`}>
      <Link className="cc-btn cc-btn--secondary cc-only-phone" href="/buscar">Buscar en todo</Link>
      <ModuleMenu role={organization.role} pending={pending} />
    </Screen>
  );
}
