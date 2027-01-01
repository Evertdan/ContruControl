import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal/legal-page';
import { publicationOf } from '@/core/access/domain/legal';
import { terms } from '@/core/access/domain/legal-texts';

export const metadata: Metadata = { title: 'Términos y condiciones · ContruControl' };

export default async function TermsPage() {
  return <LegalPage text="terms" points={terms} publication={publicationOf(process.env, new Date())} other={{ label: 'Aviso de privacidad', href: '/privacidad' }} />;
}
