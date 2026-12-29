import type { Metadata } from 'next';
import { Notices } from './notices';

export const metadata: Metadata = { title: 'Avisos · ContruControl' };

export default function NoticesPage() {
  return <Notices />;
}
