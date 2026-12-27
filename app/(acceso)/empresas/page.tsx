import type { Metadata } from 'next';
import { Companies } from './companies';

export const metadata: Metadata = { title: 'Elige una empresa · ContruControl' };

export default function CompaniesPage() {
  return <Companies />;
}
