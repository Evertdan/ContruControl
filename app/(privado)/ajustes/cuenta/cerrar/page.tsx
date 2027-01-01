import type { Metadata } from 'next';
import { CloseAccount } from './close-account';

export const metadata: Metadata = { title: 'Cerrar la cuenta · ContruControl' };

export default function CloseAccountPage() {
  return <CloseAccount />;
}
