import type { Metadata } from 'next';
import { Catalog } from './catalog';

export const metadata: Metadata = { title: 'Catálogo · ContruControl' };

export default function CatalogPage() {
  return <Catalog />;
}
