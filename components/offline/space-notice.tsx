'use client';
import { useEffect, useState } from 'react';
import { isAlmostFull } from '@/lib/offline/space';
import { Alert } from '../ui/alert';
import { useOffline } from './sync';

/** Says that the next capture might not fit. It looks again each time that the sync advances, because that frees space. */
export function SpaceNotice() {
  const { state } = useOffline();
  const [isFull, setIsFull] = useState(false);
  useEffect(() => {
    let isCurrent = true;
    isAlmostFull().then((answer) => { if (isCurrent) setIsFull(answer); }, () => {});
    return () => { isCurrent = false; };
  }, [state]);
  return isFull && <Alert tone="warning">Queda poco espacio en este dispositivo y la próxima captura podría no guardarse. Sube lo pendiente y borra archivos que no uses.</Alert>;
}
