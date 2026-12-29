import type { Metadata } from 'next';
import { TakeList } from './take-list';

export const metadata: Metadata = { title: 'Pase de lista · ContruControl' };

export default function TakeListPage() {
  return <TakeList />;
}
