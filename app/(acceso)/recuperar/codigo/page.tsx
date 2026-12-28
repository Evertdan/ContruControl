import type { Metadata } from 'next';
import { AccessPage } from '../../access-page';
import { ResetForm } from './reset-form';

export const metadata: Metadata = { title: 'Nueva contraseña · ContruControl' };

export default function ResetPage() {
  return <AccessPage back="/recuperar" title="Nueva contraseña"><ResetForm /></AccessPage>;
}
