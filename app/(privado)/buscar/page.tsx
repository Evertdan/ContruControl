import type { Metadata } from 'next';
import { Search } from './search';

export const metadata: Metadata = { title: 'Buscar · ContruControl' };

export default function SearchPage() {
  return <Search />;
}
