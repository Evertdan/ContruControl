import type { Metadata } from 'next';
import { CompareLists } from './compare-lists';

export const metadata: Metadata = { title: 'Comparar listas · ContruControl' };

export default function CompareListsPage() {
  return <CompareLists />;
}
