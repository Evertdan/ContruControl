import type { Metadata } from 'next';
import { CompanyForm } from './company-form';

export const metadata: Metadata = { title: 'Tu empresa · ContruControl' };

export default function CreateCompanyPage() {
  return (
    <main className="cc-start">
      <header>
        <h1>Tu empresa</h1>
        <p className="cc-note">Estos datos aparecen en tus documentos</p>
      </header>
      <CompanyForm />
    </main>
  );
}
