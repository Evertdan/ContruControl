import type { Metadata } from 'next';
import Link from 'next/link';
import { AccessPage } from '../access-page';
import { SignUpForm } from './sign-up-form';

export const metadata: Metadata = { title: 'Crea tu cuenta · ContruControl' };

export default function SignUpPage() {
  return (
    <AccessPage back="/entrar" title="Crea tu cuenta" note="30 días de prueba, sin tarjeta">
      <div className="cc-access__brand">
        {/* eslint-disable-next-line @next/next/no-img-element -- a brand SVG needs no optimization */}
        <img src="/brand/logo-horizontal.svg" alt="ContruControl" width={203} />
      </div>
      <SignUpForm />
      <p className="cc-access__other">¿Ya tienes cuenta? <Link href="/entrar">Entra</Link></p>
    </AccessPage>
  );
}
