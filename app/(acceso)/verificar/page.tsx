import type { Metadata } from 'next';
import { AccessPage } from '../access-page';
import { VerifyForm } from './verify-form';

export const metadata: Metadata = { title: 'Verifica tu correo · ContruControl' };

export default function VerifyPage() {
  return <AccessPage back="/crear-cuenta" title="Verifica tu correo"><VerifyForm /></AccessPage>;
}
