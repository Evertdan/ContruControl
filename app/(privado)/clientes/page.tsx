import type { Metadata } from 'next';
import { Clients } from './clients';

export const metadata: Metadata = { title: 'Clientes · ContruControl' };

export default function ClientsPage() {
  return <Clients />;
}
