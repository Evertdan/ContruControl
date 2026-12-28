import type { Metadata } from 'next';
import { Gallery } from './gallery';

export const metadata: Metadata = { title: 'Fotos de la obra · ContruControl' };

export default async function GalleryPage({ params }: { params: Promise<{ id: string }> }) {
  return <Gallery id={(await params).id} />;
}
