import type { Metadata } from 'next';
import { CompanyData } from './company-data';

export const metadata: Metadata = { title: 'Datos y cierre · ContruControl' };

export default function CompanyDataPage() {
  return <CompanyData />;
}
