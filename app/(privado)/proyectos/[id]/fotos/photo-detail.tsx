'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { fileToShare, shareFile } from '@/components/files/share';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { formatDay } from '@/core/shared/dates';

export type Photo = { id: string; description: string | null; place: string | null; latitude: number | null; longitude: number | null; category: string | null; day: string; taken_at: string | null; author: string | null; daily_log_id: string | null };

const hourOf = (moment: string) => new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(moment));

/** A photo with what is known of it. */
export function PhotoDetail({ photo, onClose }: { photo: Photo; onClose: () => void }) {
  const { id, day, taken_at, latitude, longitude } = photo;
  const title = photo.description ?? 'Foto';
  const [file, setFile] = useState<File>();
  const [hasFailed, setHasFailed] = useState(false);
  const [problem, setProblem] = useState<string>();
  // Ready before the tap: the phone opens its menu only right after it.
  useEffect(() => {
    let isCurrent = true;
    fileToShare(`/api/files/${id}`, `${title} ${day}.jpg`, 'image/jpeg').then((one) => { if (isCurrent) setFile(one); });
    return () => { isCurrent = false; };
  }, [id, title, day]);
  const facts = [
    ['Fecha', `${formatDay(day)}${taken_at ? `, ${hourOf(taken_at)}` : ''}`],
    ['Partida', photo.category],
    ['Subió', photo.author],
    ['Lugar', photo.place ?? (latitude !== null && longitude !== null ? `${latitude}, ${longitude}` : null)],
  ].filter(([, value]) => value);
  return (
    <Sheet open title={title} onClose={onClose}>
      {hasFailed ? <Alert tone="error">No pudimos mostrar esta foto. Revisa tu conexión e intenta de nuevo.</Alert> : (
        // eslint-disable-next-line @next/next/no-img-element -- a private file, already small
        <img className="cc-photo" src={`/api/files/${id}`} alt={title} onError={() => setHasFailed(true)} />
      )}
      <dl className="cc-facts">{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {problem && <Alert tone="error">{problem}</Alert>}
      <div className="cc-row">
        {photo.daily_log_id && <Link className="cc-btn cc-btn--secondary" href={`/bitacoras/${photo.daily_log_id}`}>Ver la bitácora de ese día</Link>}
        {file && <Button variant="secondary" onClick={() => void shareFile(file).then(setProblem)}>Compartir</Button>}
        <a className="cc-btn cc-btn--primary" href={`/api/files/${id}?download=true`}>Descargar</a>
      </div>
    </Sheet>
  );
}
