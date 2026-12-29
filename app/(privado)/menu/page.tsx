import type { Metadata } from 'next';
import { Menu } from './menu';

export const metadata: Metadata = { title: 'Más · ContruControl' };

export default function MenuPage() {
  return <Menu />;
}
