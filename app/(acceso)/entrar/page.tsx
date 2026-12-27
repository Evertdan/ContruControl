import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { SignInForm } from './sign-in-form';

export const metadata: Metadata = { title: 'Entrar · ContruControl' };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ aviso?: string }> }) {
  const { aviso } = await searchParams;
  return (
    <main className="cc-access__main cc-access__main--first">
      <div className="cc-access__body">
        <div className="cc-access__brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- a brand SVG needs no optimization */}
          <img src="/brand/logo-horizontal.svg" alt="ContruControl" width={240} />
          <p>Tu obra, bajo control.</p>
        </div>
        <h1>Entra a tu cuenta</h1>
        {aviso === 'contrasena' && <Alert tone="success">Guardamos tu contraseña nueva. Entra con ella.</Alert>}
        <SignInForm />
        <p className="cc-access__other">¿No tienes cuenta? <Link href="/crear-cuenta">Crea tu empresa</Link></p>
      </div>
    </main>
  );
}
