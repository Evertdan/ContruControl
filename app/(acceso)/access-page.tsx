import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/icon';

/** A step of the access, with the way back to the previous one. */
export function AccessPage({ back, title, note, children }: { back?: string; title: string; note?: string; children: ReactNode }) {
  return (
    <main className="cc-access__main">
      <header className="cc-access__bar">
        {back && <Link href={back} className="cc-btn cc-btn--icon" aria-label="Regresar"><Icon name="back" size={24} /></Link>}
        <div>
          <h1>{title}</h1>
          {note && <p className="cc-note">{note}</p>}
        </div>
      </header>
      <div className="cc-access__body">{children}</div>
    </main>
  );
}
