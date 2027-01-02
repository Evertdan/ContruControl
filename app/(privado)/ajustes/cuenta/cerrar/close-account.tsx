'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { type Closing, closingDay, hasStarted, useClosing } from '@/components/navigation/closing';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { type Column, DataTable } from '@/components/ui/table';
import { useSend } from '@/components/use-send';
import { missingFromCopy } from '@/core/account/domain/copy-content';
import { usePlanInClosing } from '../plan-in-closing';
import { DataCopy } from '../data-copy';

type Rule = { what: string; time: string; who: 'Nosotros' | 'Tu empresa' };
/** What the law asks to keep: decision of the owner of 30 December 2026, docs/07. */
const rules: Rule[] = [
  { what: 'Facturas y contabilidad de la suscripción', time: '5 años desde la declaración', who: 'Nosotros' },
  { what: 'Contrato, versión aceptada y comprobantes de cobro', time: '10 años', who: 'Nosotros' },
  { what: 'Nóminas y listas de raya', time: '5 años', who: 'Tu empresa' },
  { what: 'Asistencia y recibos de pago', time: 'El último año y uno más después de terminar la relación laboral', who: 'Tu empresa' },
  { what: 'Contabilidad y facturas de tus obras', time: '5 años desde la declaración', who: 'Tu empresa' },
  { what: 'Contratos, estimaciones y comprobantes de tus obras', time: '10 años', who: 'Tu empresa' },
];
const columns: Column<Rule>[] = [
  { key: 'what', header: 'Qué', cell: ({ what }) => <strong>{what}</strong> },
  { key: 'time', header: 'Cuánto tiempo', cell: ({ time }) => time },
  { key: 'who', header: 'Quién lo conserva', cell: ({ who }) => who },
];

/** `plan` says what happens with the plan. Without one, everything keeps working. */
const erased = (plan?: string) => [
  plan ? 'Durante 30 días puedes cancelar el cierre.' : 'Durante 30 días todo sigue funcionando y puedes cancelar el cierre.',
  ...(plan ? [plan] : []),
  'Después se borra todo lo que capturó la empresa: clientes, cotizaciones, obras, dinero, personal, inventario, fotos y documentos. Nadie lo puede recuperar.',
  'También se borran las cuentas de las personas que no estén en otra empresa.',
  'Las copias de seguridad desaparecen en otros 30 días como máximo.',
  'Queda una constancia con el nombre de la empresa, la fecha y quién lo pidió, y la aceptación de los términos de cada persona borrada.',
  'Avisamos a los Admin al cerrar, 7 días antes y 1 día antes del borrado.',
];
/** With the erasing off: nothing here may promise a date. */
const kept = (plan?: string) => [
  plan ? 'La cuenta queda en proceso de cierre.' : 'La cuenta queda en proceso de cierre y todo sigue funcionando.',
  ...(plan ? [plan] : []),
  'Por ahora no se borra nada: conservamos los datos.',
  'Solo se borrarán después de un nuevo aviso a los Admin.',
  'Puedes cancelar el cierre cuando quieras.',
];

export function CloseAccount() {
  const { closing, status, reload } = useClosing();
  return (
    <Screen title="Cerrar la cuenta" back="/ajustes/cuenta" needs="organization.close">
      {!closing ? (
        status === undefined ? <LoadingList label="Cargando el cierre" /> : <LoadProblem status={status} title="No pudimos cargar el cierre" onRetry={reload} />
      ) : closing.closes_at && !closing.must_ask_again ? (
        <Asked closing={closing} />
      ) : (
        <>
          <What isErasing={closing.is_erasing} />
          <section className="cc-card cc-section" aria-labelledby="kept">
            <h2 id="kept">Qué se debe conservar</h2>
            <p>La ley pide guardar estos documentos. Lo que dice «Tu empresa» lo guardas tú: descárgalo antes de cerrar.</p>
            <DataTable caption="Documentos y plazos" columns={columns} rows={rules} rowKey={({ what }) => what} empty={null} />
          </section>
          <DataCopy />
          <Confirm />
        </>
      )}
    </Screen>
  );
}

function What({ isErasing }: { isErasing: boolean }) {
  const { before, isLoading } = usePlanInClosing();
  return (
    <section className="cc-card cc-section" aria-labelledby="erased">
      <h2 id="erased">Qué pasa al cerrar</h2>
      {isLoading ? <LoadingList label="Revisando tu plan" /> : <ul>{(isErasing ? erased : kept)(before).map((one) => <li key={one}>{one}</li>)}</ul>}
      <p>Antes de cerrar, sincroniza los teléfonos de tu equipo. Lo capturado que no se haya enviado se pierde.</p>
    </section>
  );
}

/** It loads the plan again: asking for the closing just changed it. */
function Asked({ closing }: { closing: Closing }) {
  const { after, isLoading } = usePlanInClosing();
  const works = isLoading ? '' : (after ?? 'Mientras tanto todo sigue funcionando.');
  return (
    <section className="cc-card cc-section">
      <h2>El cierre está pedido</h2>
      <p>
        {closing.has_started ? hasStarted : closing.erases_at
          ? `Desde el ${closingDay(closing.erases_at)} se borran los datos. Avisamos a los Admin ahora, 7 días antes y 1 día antes.`
          : 'Los datos solo se borrarán después de un nuevo aviso a los Admin.'}
      </p>
      {!closing.has_started && works && <p>{works}</p>}
      <Link className="cc-btn cc-btn--secondary" href="/ajustes/cuenta">{closing.can_cancel ? 'Descargar la copia o cancelar el cierre' : 'Ver el cierre'}</Link>
    </section>
  );
}

function Confirm() {
  const { name } = useMember().organization;
  const { tell } = useClosing();
  const { busy, problem, send } = useSend();
  const [typed, setTyped] = useState('');
  const [hasDownloaded, setHasDownloaded] = useState(false);
  const missing = problem?.fields.has_downloaded;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const answer = await send<Closing>('POST', '/api/account/close', { name: typed, has_downloaded: hasDownloaded });
    if (!answer) return;
    tell(answer);
    window.scrollTo(0, 0);
  }
  return (
    <form className="cc-card cc-section" aria-labelledby="confirm" onSubmit={submit} noValidate>
      <h2 id="confirm">Confirma el cierre</h2>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <label className="cc-choice"><input type="checkbox" checked={hasDownloaded} aria-invalid={Boolean(missing)} aria-describedby={missing ? 'missing' : undefined} onChange={(event) => setHasDownloaded(event.target.checked)} />{missingFromCopy.length > 0 ? 'Ya descargué lo que mi empresa debe conservar, también los PDF.' : 'Ya descargué lo que mi empresa debe conservar.'}</label>
      {missing && <p id="missing" className="cc-field__error">{missing}</p>}
      <TextField label="Nombre de la empresa" hint={`Escribe «${name}» para confirmar.`} autoComplete="off" value={typed} error={problem?.fields.name} onChange={(event) => setTyped(event.target.value)} />
      <div className="cc-row">
        <Link className="cc-btn cc-btn--secondary" href="/ajustes/cuenta">Conservar la cuenta</Link>
        <Button type="submit" variant="danger" busy={busy}>Cerrar la cuenta</Button>
      </div>
    </form>
  );
}
