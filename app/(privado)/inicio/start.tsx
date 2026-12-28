'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { SignOut } from '@/components/navigation/sign-out';

/** Where a person arrives after entering. The summary of the day continues here. */
export function Start() {
  const { name, organization } = useMember();
  return (
    <Screen title={name ? `Hola, ${name}` : 'Hola'}>
      <p>Entraste a {organization.name}.</p>
      <Link className="cc-btn cc-btn--secondary" href="/empresas">Cambiar de empresa</Link>
      <SignOut />
    </Screen>
  );
}
