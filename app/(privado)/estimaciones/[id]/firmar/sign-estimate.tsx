'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useUpload } from '@/components/files/use-upload';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { FilePicker } from '@/components/ui/file-picker';
import { SignaturePad } from '@/components/ui/signature-pad';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { permissions } from '@/core/shared/permissions';
import { FileProblem, prepareFile } from '@/lib/offline/photos';
import { type Estimate, money } from '../../estimate';

const parties = [['client', 'Cliente'], ['contractor', 'Contratista']] as const;

/** Both parties sign on this phone. An admin can upload instead the paper that they signed. */
export function SignEstimate({ id }: { id: string }) {
  const { name } = useMember();
  const { status, data: estimate, reload } = useLoad<Estimate>(`/api/estimates/${id}`);
  const project = useLoad<{ client_name?: string }>(estimate ? `/api/projects/${estimate.project_id}` : '/api/me');
  const isReady = estimate && project.status !== undefined;
  return (
    <Screen title="Firmar" subtitle={estimate && [estimate.folio, estimate.total_cents !== undefined && money(estimate.total_cents)].filter(Boolean).join(' · ')} back={`/estimaciones/${id}`} needs="estimate.send">
      {(status === undefined || (estimate && !isReady)) && <LoadingList label="Cargando la estimación" />}
      {status === 404 && <Message title="No encontramos esta estimación" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !estimate && <LoadProblem status={status} title="No pudimos cargar la estimación" onRetry={reload} />}
      {isReady && (estimate.status === 'sent' ? <Signatures key={`${estimate.version} ${estimate.signatures.length}`} estimate={estimate} names={{ client: project.data?.client_name ?? '', contractor: name }} onReload={reload} /> : <Message title="Solo se firma una estimación enviada" detail="Vuelve a la estimación para ver en qué estado está." />)}
    </Screen>
  );
}

type Party = 'client' | 'contractor';
type Drawing = { id: string; image: File; /** The one of the profile. */ isSaved?: boolean };
const own = '/api/settings/profile/signature';
function Signatures({ estimate, names: proposed, onReload }: { estimate: Estimate; names: Record<Party, string>; onReload: () => void }) {
  const router = useRouter();
  const canUpload = Boolean(permissions['estimate.sign_paper'][useMember().organization.role]);
  const { isUploading, uploadProblem, upload } = useUpload();
  const { busy, problem, send } = useSend();
  const [names, setNames] = useState(proposed);
  /** Each drawing is another file; the same one keeps its id between tries. */
  const [drawn, setDrawn] = useState<Partial<Record<Party, Drawing>>>({});
  const [paper, setPaper] = useState<Drawing>();
  const [sheets, setSheets] = useState({ client: 0, contractor: 0 }); // another number is a clean one
  const [failure, setFailure] = useState<string>();
  const [isChecked, setIsChecked] = useState(false);
  const isBusy = busy || isUploading;
  const hasOwn = useLoad<{ has_signature: boolean }>('/api/settings/profile').data?.has_signature;
  const signed = (party: Party) => estimate.signatures.find((one) => one.party === party);
  const missing = parties.map(([party]) => party).filter((party) => !signed(party));
  const back = () => router.push(`/estimaciones/${estimate.id}`);

  async function save() {
    setIsChecked(true);
    const ready = missing.filter((party) => drawn[party]);
    if (isBusy || ready.length === 0 || ready.some((party) => !names[party].trim())) return;
    let { version } = estimate;
    for (const party of ready) {
      const { id, image } = drawn[party]!;
      const answer = (await upload(id, image)) && (await send<Estimate>('POST', `/api/estimates/${estimate.id}/signatures`, { version, party, signer_name: names[party].trim(), signature_file_id: id }));
      if (!answer) return;
      ({ version } = answer);
    }
    back();
  }
  /** A copy: changing it later in the profile does not touch what was signed. */
  async function takeOwn() {
    setFailure(undefined);
    try {
      const answer = await fetch(own, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      const image = new File([await answer.blob()], 'firma.png', { type: 'image/png' });
      setDrawn((before) => ({ ...before, contractor: { id: crypto.randomUUID(), image, isSaved: true } }));
    } catch {
      setFailure('No pudimos traer tu firma guardada. Dibújala, o intenta de nuevo.');
    }
  }
  async function pickPaper(file: File) {
    setFailure(undefined);
    try {
      const { name, type, bytes } = await prepareFile(file);
      if (type === 'application/xml') throw new FileProblem('Usa una foto o un PDF.');
      setPaper({ id: crypto.randomUUID(), image: new File([bytes], name, { type }) });
    } catch (error) {
      setFailure(error instanceof FileProblem ? error.message : 'No pudimos abrir este archivo. Intenta con otro.');
    }
  }
  async function savePaper() {
    if (paper && (await upload(paper.id, paper.image)) && (await send('POST', `/api/estimates/${estimate.id}/signatures`, { version: estimate.version, signed_document_file_id: paper.id }))) back();
  }
  const { fields = {} } = problem ?? {};
  const isOld = problem?.code === 'VERSION_CONFLICT' || problem?.code === 'INVALID_TRANSITION';
  return (
    <>
      <Alert tone="info">Si después cambias la estimación, las firmas se anulan.</Alert>
      {(uploadProblem ?? problem) && <Alert tone="error" action={isOld ? <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button> : undefined}>{uploadProblem ?? fields.signature_file_id ?? fields.signed_document_file_id ?? problem!.message}</Alert>}
      {failure && <Alert tone="error">{failure}</Alert>}
      {parties.map(([party, label]) => (
        <section key={party} className="cc-card cc-form" aria-label={label}>
          <h2>{label}</h2>
          {signed(party) ? <p><Badge tone="success" icon="check">Firmó</Badge> {signed(party)!.signer_name}</p> : (
            <>
              <TextField label="Nombre de quien firma" autoComplete="off" maxLength={120} value={names[party]} disabled={isBusy} error={isChecked && drawn[party] && !names[party].trim() ? 'Escribe el nombre de quien firma.' : undefined} onChange={({ target }) => setNames({ ...names, [party]: target.value })} />
              {/* eslint-disable-next-line @next/next/no-img-element -- a private image */}
              {drawn[party]?.isSaved ? <img className="cc-signature__saved" src={own} alt="Tu firma guardada" /> : <SignaturePad key={sheets[party]} label={`Firma: ${label.toLowerCase()}`} hint="Firma con el dedo." disabled={isBusy} onDraw={(image) => setDrawn((before) => ({ ...before, [party]: { id: crypto.randomUUID(), image } }))} />}
              {party === 'contractor' && hasOwn && !drawn.contractor && <Button variant="secondary" disabled={isBusy} onClick={() => void takeOwn()}>Usar mi firma guardada</Button>}
              <Button variant="tertiary" aria-label={`Limpiar la firma: ${label.toLowerCase()}`} disabled={!drawn[party] || isBusy} onClick={() => { setDrawn({ ...drawn, [party]: undefined }); setSheets({ ...sheets, [party]: sheets[party] + 1 }); }}>Limpiar</Button>
            </>
          )}
        </section>
      ))}
      {isChecked && missing.every((party) => !drawn[party]) && <p className="cc-field__error" role="alert">Falta firmar.</p>}
      {missing.length > 0 && <Button busy={isBusy} onClick={() => void save()}>Guardar firmas</Button>}
      {canUpload && (
        <section className="cc-card cc-form" aria-label="Documento en papel">
          <h2>¿La firmaron en papel?</h2>
          {estimate.signed_pdf_file_id ? <Alert tone="info">Ya se subió el documento firmado. Para cambiarlo, regresa la estimación a borrador.</Alert> : (
            <>
              <FilePicker label="Subir documento firmado" hint="Una foto o un PDF de hasta 10 MB." accept="image/*,application/pdf" {...(paper && { file: paper.image })} disabled={isBusy} onPick={(file) => void pickPaper(file)} />
              {paper && <Button variant="secondary" busy={isBusy} onClick={() => void savePaper()}>Guardar documento</Button>}
            </>
          )}
        </section>
      )}
    </>
  );
}
