import type { Metadata } from 'next';
import { NewIncome } from './new-income';

export const metadata: Metadata = { title: 'Registrar ingreso · ContruControl' };

export default function NewIncomePage() {
  return <NewIncome />;
}
