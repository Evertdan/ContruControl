import type { Metadata } from 'next';
import { Company } from './company';

export const metadata: Metadata = { title: 'Empresa y documentos · ContruControl' };

export default function CompanyPage() {
  return <Company />;
}
