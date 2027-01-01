'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { useSettled } from '@/components/use-list';
import { permissions } from '@/core/shared/permissions';
import { EstimateRows, useEstimates } from './estimate-list';

/** Of every project that this person reaches. */
export function Estimates() {
  const canCreate = Boolean(permissions['estimate.create'][useMember().organization.role]);
  const [search, setSearch] = useState('');
  const list = useEstimates({ q: useSettled(search.trim()) });
  // The one that was there stays while another search loads: it is the same for all of them.
  const [month, setMonth] = useState<number>();
  const counted = list.first?.this_month;
  if (counted !== undefined && counted !== month) setMonth(counted);
  const add = canCreate && <Link className="cc-btn cc-btn--primary" href="/estimaciones/nueva"><Icon name="add" />Nueva estimación</Link>;
  return (
    <Screen title="Estimaciones" subtitle={month === undefined ? undefined : `${month} este mes`} needs="estimate.read" action={add}>
      <TextField label="Buscar por folio, obra o cliente" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      <EstimateRows {...list} />
      <div className="cc-only-phone">{add}</div>
    </Screen>
  );
}
