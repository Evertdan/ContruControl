import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal/legal-page';
import { publicationOf } from '@/core/access/domain/legal';
import { privacy } from '@/core/access/domain/legal-texts';

export const metadata: Metadata = { title: 'Aviso de privacidad · ContruControl' };

export default async function PrivacyPage() {
  return <LegalPage text="privacy" points={privacy} publication={publicationOf(process.env, new Date())} other={{ label: 'Términos y condiciones', href: '/terminos' }} />;
}
