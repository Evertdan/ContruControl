import type { Metadata } from 'next';
import { Move } from '../move';

export const metadata: Metadata = { title: 'Usar material · ContruControl' };

export default function UsePage() {
  return <Move kind="consumption" />;
}
