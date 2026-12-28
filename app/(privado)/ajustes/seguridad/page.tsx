import type { Metadata } from 'next';
import { Security } from './security';

export const metadata: Metadata = { title: 'Seguridad · ContruControl' };

export default function SecurityPage() {
  return <Security />;
}
