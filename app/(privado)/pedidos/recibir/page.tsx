import type { Metadata } from 'next';
import { Receive } from './receive';

export const metadata: Metadata = { title: 'Recibir material · ContruControl' };

export default function ReceivePage() {
  return <Receive />;
}
