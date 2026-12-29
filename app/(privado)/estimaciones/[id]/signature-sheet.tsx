'use client';
import { useState } from 'react';
import { momentName } from '@/components/offline/describe';
import { Alert } from '@/components/ui/alert';
import { Sheet } from '@/components/ui/sheet';
import type { Estimate } from '../estimate';

/** Who signed, when, and the drawing as it was saved. */
export function SignatureSheet({ signature: { party, signer_name, signed_at, signature_file_id }, onClose }: { signature: Estimate['signatures'][number]; onClose: () => void }) {
  const [now] = useState(() => new Date());
  const [hasFailed, setHasFailed] = useState(false);
  return (
    <Sheet open title={party === 'client' ? 'Firma del cliente' : 'Firma del contratista'} onClose={onClose}>
      {hasFailed ? <Alert tone="error">No pudimos abrir la firma. Revisa tu conexión e intenta de nuevo.</Alert> : (
        // eslint-disable-next-line @next/next/no-img-element -- a private file, with an address that ends
        <img className="cc-signature__saved" src={`/api/files/${signature_file_id}`} alt={`Firma de ${signer_name}`} onError={() => setHasFailed(true)} />
      )}
      <dl className="cc-facts">
        <div><dt>Nombre</dt><dd>{signer_name}</dd></div>
        <div><dt>Firmó</dt><dd>{momentName(signed_at, now)}</dd></div>
      </dl>
    </Sheet>
  );
}
