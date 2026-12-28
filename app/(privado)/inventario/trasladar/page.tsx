import type { Metadata } from 'next';
import { Move } from '../move';

export const metadata: Metadata = { title: 'Trasladar material · ContruControl' };

export default function TransferPage() {
  return <Move kind="transfer" />;
}
