import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/ui/icon';
import { AccessPage } from '../access-page';
import { RecoverForm } from './recover-form';

export const metadata: Metadata = { title: 'Recupera tu acceso · ContruControl' };

export default function RecoverPage() {
  return (
    <AccessPage back="/entrar" title="Recupera tu acceso" note="Te enviaremos un código para crear otra contraseña.">
      <div className="cc-access__brand cc-access__form">
        <span className="cc-access__icon"><Icon name="help" size={28} /></span>
        <h2>¿Olvidaste tu contraseña?</h2>
      </div>
      <RecoverForm />
      <p className="cc-access__other"><Link href="/entrar">Volver</Link></p>
    </AccessPage>
  );
}
