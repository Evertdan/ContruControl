'use client';
import { type FormEvent, useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';

/** The account of a client in PDF. It never has costs or profit, so it can be sent as it is. */
export function Statement({ client: { id, name }, onClose }: { client: { id: string; name: string }; onClose: () => void }) {
  const [ask, setAsk] = useState<string>();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAsk(JSON.stringify({ kind: 'client', client_id: id, note: String(new FormData(event.currentTarget).get('note')).trim() }));
  }
  if (ask) return <PdfSheet title="Estado de cuenta" address="/api/reports" ask={ask} gone="No encontramos este cliente." name={`Estado de cuenta ${name}`} onClose={onClose} />;
  return (
    <Sheet open title="Estado de cuenta" onClose={onClose}>
      <form className="cc-form" onSubmit={submit}>
        <p>{name}: obras, pagos recibidos y saldo. No incluye costos ni utilidad.</p>
        <TextAreaField label="Nota (opcional)" name="note" maxLength={1000} rows={3} />
        <Button type="submit">Preparar PDF</Button>
      </form>
    </Sheet>
  );
}
