import type { Metadata } from 'next';
import { InvitePerson } from './invite-person';

export const metadata: Metadata = { title: 'Invitar persona · ContruControl' };

export default function InvitePage() {
  return <InvitePerson />;
}
