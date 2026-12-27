'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { SignaturePad } from '@/components/ui/signature-pad';
import { useSend } from '@/components/use-send';

export function Signature({ hasSignature }: { hasSignature: boolean }) {
  const { busy, problem, send, forget } = useSend();
  // The address is always the same, so each visit and each change ask for it again.
  const [saved, setSaved] = useState(() => ({ hasSignature, turn: Date.now() }));
  const [isOpen, setIsOpen] = useState(false);
  const [drawn, setDrawn] = useState<File>();
  const [sheet, setSheet] = useState(0); // another number is a clean one
  const clean = () => { setDrawn(undefined); setSheet((one) => one + 1); };
  async function save(method: 'PUT' | 'DELETE', image?: File) {
    const answer = await send<{ has_signature: boolean }>(method, '/api/settings/profile/signature', image);
    if (!answer) return;
    setSaved(({ turn }) => ({ hasSignature: answer.has_signature, turn: turn + 1 }));
    setIsOpen(false);
  }
  return (
    <section className="cc-card" aria-labelledby="signature">
      <h2 id="signature">Tu firma</h2>
      <p className="cc-note">Se usa en estimaciones. Cambiarla no modifica lo que ya firmaste.</p>
      {problem && !isOpen && <Alert tone="error">{problem.message}</Alert>}
      {/* eslint-disable-next-line @next/next/no-img-element -- a private image */}
      {saved.hasSignature && <img className="cc-signature__saved" src={`/api/settings/profile/signature?${saved.turn}`} alt="Tu firma guardada" />}
      <div className="cc-logo">
        <Button variant="secondary" disabled={busy} onClick={() => { forget(); clean(); setIsOpen(true); }}>{saved.hasSignature ? 'Cambiar firma' : 'Agregar firma'}</Button>
        {saved.hasSignature && <Button variant="tertiary" disabled={busy} onClick={() => save('DELETE')}>Borrar firma</Button>}
      </div>
      {isOpen && (
        <Sheet open title="Tu firma" onClose={() => { if (!busy) setIsOpen(false); }}>
          {problem && <Alert tone="error">{problem.message}</Alert>}
          <SignaturePad key={sheet} label="Área de firma" hint="Firma aquí con el dedo o con el mouse." disabled={busy} onDraw={setDrawn} />
          <Button variant="tertiary" disabled={!drawn || busy} onClick={clean}>Limpiar</Button>
          <Button disabled={!drawn} busy={busy} onClick={() => { if (drawn) void save('PUT', drawn); }}>Guardar</Button>
        </Sheet>
      )}
    </section>
  );
}
