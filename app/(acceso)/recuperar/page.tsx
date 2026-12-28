import type { Metadata } from 'next';
import Link from 'next/link';
import { AccessPage } from '../access-page';
import { RecoverForm } from './recover-form';

export const metadata: Metadata = { title: 'Recupera tu acceso · ContruControl' };

export default function RecoverPage() {
  return (
    <AccessPage back="/entrar" title="Recupera tu acceso" note="Te enviaremos un código para crear otra contraseña.">
      <RecoverForm />
      <p className="cc-access__other"><Link href="/entrar">Volver</Link></p>
    </AccessPage>
  );
}
