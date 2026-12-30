import type { Metadata } from 'next';
import { Work } from './work';

export const metadata: Metadata = { title: 'Uso y combustible · ContruControl' };

export default function WorkPage() {
  return <Work />;
}
