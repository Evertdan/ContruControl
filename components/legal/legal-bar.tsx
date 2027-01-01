'use client';
import { useRouter } from 'next/navigation';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';

export function LegalBar() {
  const router = useRouter();
  // The registration opens these texts in another tab, where there is nothing to go back to.
  const back = () => { if (window.history.length > 1) router.back(); else router.push('/'); };
  return (
    <div className="cc-legal__bar">
      <Button variant="icon" aria-label="Regresar" onClick={back}><Icon name="back" size={24} /></Button>
      <Button variant="secondary" onClick={() => window.print()}>Imprimir</Button>
    </div>
  );
}
