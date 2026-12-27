'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { LogoField } from './logo-field';

type Problem = { message: string; fields: Record<string, string> };
const failed = 'Algo falló de nuestro lado. Inténtalo de nuevo.';
// A full load: what this tab showed of another company does not stay in memory.
const start = () => window.location.replace('/inicio');

export function CompanyForm() {
  // The same id in every attempt: if the answer is lost, trying again does not create two companies.
  const [id] = useState(() => crypto.randomUUID());
  const [state, setState] = useState<'ready' | 'busy'>('ready');
  /** What the person must know of the company that was created. */
  const [notice, setNotice] = useState<string>();
  const [problem, setProblem] = useState<Problem>();
  const [logo, setLogo] = useState<File>();
  useEffect(() => {
    fetch('/api/me', { cache: 'no-store' }).then(({ status }) => status === 401 && window.location.replace('/entrar'), () => {});
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === 'busy') return;
    const body = { id, ...Object.fromEntries(new FormData(event.currentTarget)) };
    setState('busy');
    setProblem(undefined);
    let created: { version: number; is_same: boolean };
    try {
      const answer = await fetch('/api/organizations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
      if (answer.status === 401) return window.location.replace('/entrar');
      const { error, ...rest } = await answer.json();
      created = rest;
      if (!answer.ok) {
        setProblem({ message: error?.message ?? failed, fields: error?.fields ?? {} });
        return setState('ready');
      }
    } catch {
      setProblem({ message: navigator.onLine ? failed : 'Sin conexión. Conéctate a internet e intenta de nuevo.', fields: {} });
      return setState('ready');
    }
    const place = `/api/settings/organization/logo?version=${created.version}&organization_id=${id}`;
    const saved = !logo || (await fetch(place, { method: 'PUT', body: logo, signal: AbortSignal.timeout(60_000) }).then(({ ok }) => ok, () => false));
    const notes = [
      !created.is_same && 'Tu empresa ya estaba creada con los datos de tu primer intento. Corrígelos desde Ajustes.',
      !saved && 'Tu empresa quedó creada, pero el logo no se subió. Usa una imagen PNG, JPG o SVG de hasta 2 MB desde Ajustes.',
    ].filter(Boolean);
    if (notes.length) setNotice(notes.join(' '));
    else start();
  }
  if (notice) return (
    <>
      <Alert tone="warning">{notice}</Alert>
      <Button onClick={start}>Continuar</Button>
    </>
  );
  const fields = problem?.fields ?? {};
  return (
    <form method="post" noValidate onSubmit={submit} className="cc-access__form cc-start__form">
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <LogoField file={logo} onChange={setLogo} />
      <TextField label="Nombre de la empresa" autoComplete="organization" name="name" error={fields.name} />
      <TextField label="RFC (opcional)" name="rfc" placeholder="XAXX010101000" autoCapitalize="characters" error={fields.rfc} />
      <SelectField label="Tipo de obra" name="company_type" error={fields.company_type}>
        {['Casa habitación', 'Comercial', 'Industrial', 'Remodelación'].map((kind) => <option key={kind}>{kind}</option>)}
      </SelectField>
      <TextField label="Ciudad" name="address" error={fields.address} />
      <Button type="submit" busy={state === 'busy'}>Crear empresa</Button>
    </form>
  );
}
