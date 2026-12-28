import type { Metadata } from 'next';
import { AccessPage } from '../../access-page';
import { Accept } from './accept';

export const metadata: Metadata = { title: 'Invitación · ContruControl', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <AccessPage title="Te invitaron a ContruControl" note="Acepta con el mismo correo que recibió la invitación.">
      <Accept token={token} />
    </AccessPage>
  );
}
