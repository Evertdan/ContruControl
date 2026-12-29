'use client';
import Link from 'next/link';
import { useState } from 'react';
import { QuoteDocument, type ShownQuote } from '@/app/cotizacion/document';
import { openPdf } from '@/components/files/pdf';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import type { QuoteStatus } from '../../quote-status';

type Quote = Omit<ShownQuote, 'company' | 'client_name' | 'issued_on' | 'status'> & { client_id: string | null };
type Company = { name: string; phone: string | null; logo_file_id: string | null };

/** What the client receives: without costs or profit. */
export function ClientPreview({ id }: { id: string }) {
  const { status, data: quote, reload } = useLoad<Quote>(`/api/quotes/${id}`);
  const client = useLoad<{ name: string }>(quote?.client_id ? `/api/clients/${quote.client_id}` : '/api/me');
  const company = useLoad<Company>('/api/settings/organization');
  const [preparing, setPreparing] = useState(false);
  const [noFile, setNoFile] = useState<string>();
  const failed = [status, client.status, company.status].find((one) => one !== undefined && one !== 200);
  const isReady = quote && company.data && client.data;
  const { organization: { role } } = useMember();
  // The same that the screen to send it accepts.
  const state = (quote as { status?: QuoteStatus } | undefined)?.status;
  const canShare = Boolean(permissions['quote.create'][role]) && (state === 'draft' || state === 'sent');
  async function getPdf() {
    setNoFile(undefined);
    setPreparing(true);
    setNoFile(await openPdf(`/api/quotes/${id}/pdf`, 'No encontramos esta cotización.'));
    setPreparing(false);
  }
  const download = (className?: string) => <Button busy={preparing} className={className} onClick={() => void getPdf()}>{preparing ? 'Preparando el PDF' : 'Descargar PDF'}</Button>;
  return (
    <Screen title="Como la recibe el cliente" subtitle={quote && (quote.folio ?? 'Borrador')} back={`/cotizaciones/${id}`} needs="quote.read" footer={isReady && (
      <div className="cc-row">
        {canShare && <Link className="cc-btn cc-btn--secondary" href={`/cotizaciones/${id}/enviar`}><Icon name="upload" />Compartir</Link>}
        {download()}
      </div>
    )}>
      {!isReady && failed === undefined && <LoadingList label="Cargando la cotización" />}
      {!isReady && failed === 404 && <Message title="No encontramos esta cotización" detail="Vuelve a la lista para elegir otra." />}
      {!isReady && failed !== undefined && failed !== 404 && <LoadProblem status={failed} title="No pudimos cargar la cotización" onRetry={() => { reload(); client.reload(); company.reload(); }} />}
      {isReady && (
        <>
          {noFile && <Alert tone="error">{noFile}</Alert>}
          <QuoteDocument
            quote={{ ...quote, issued_on: null, client_name: quote.client_id ? client.data!.name : 'tu cliente', company: { name: company.data!.name, phone: company.data!.phone, logo_url: company.data!.logo_file_id && `/api/files/${company.data!.logo_file_id}` } }}
            isPreview
          />
          {download('cc-desktop-action')}
        </>
      )}
    </Screen>
  );
}
