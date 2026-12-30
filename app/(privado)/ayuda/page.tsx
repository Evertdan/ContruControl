import type { Metadata } from 'next';
import { Help } from './help';

export const metadata: Metadata = { title: 'Ayuda · ContruControl' };

export default function HelpPage() {
  return <Help />;
}
