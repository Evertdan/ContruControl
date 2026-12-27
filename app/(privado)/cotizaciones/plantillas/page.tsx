import type { Metadata } from 'next';
import { Templates } from './templates';

export const metadata: Metadata = { title: 'Plantillas · ContruControl' };

export default function TemplatesPage() {
  return <Templates />;
}
