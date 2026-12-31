'use client';
import { useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import type { Place } from './stock';

/** More places than this do not read well as pills beside the search. */
const mostPills = 4;
const wide = () => matchMedia('(min-width: 1024px)');
const onResize = (changed: () => void) => {
  const query = wide();
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};
/** Where a phone and a desktop are designed with other words or other parts. */
export const useIsWide = () => useSyncExternalStore(onResize, () => wide().matches, () => false);

type Props = { places: Place[]; value: string; isWide: boolean; onChange: (id: string) => void };

/** Which place is looked at: pills or a select on a desktop, a pin that opens a sheet on a phone. */
export function PlacePicker({ places, value, isWide, onChange }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const choose = (id: string) => { onChange(id); setIsOpen(false); };
  if (isWide && places.length > mostPills) {
    return (
      <SelectField label="Ubicación" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Todas</option>
        {places.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </SelectField>
    );
  }
  if (isWide) {
    return (
      <div className="cc-pills" role="group" aria-label="Ubicación">
        {[{ id: '', name: 'Todo' }, ...places].map(({ id, name }) => <button key={id} type="button" className="cc-pill" aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}
      </div>
    );
  }
  return (
    <>
      {/* The icons have no pin: the site is the closest. */}
      <Button variant="icon" aria-label="Elegir ubicación" aria-haspopup="dialog" onClick={() => setIsOpen(true)}><Icon name="site" size={24} /></Button>
      <Sheet open={isOpen} title="¿Dónde?" onClose={() => setIsOpen(false)}>
        <ul className="cc-links cc-stock__list">
          {[{ id: '', name: 'Todas las ubicaciones', kind: 'warehouse' }, ...places].map(({ id, name, kind }) => (
            <li key={id}>
              <button type="button" aria-current={value === id || undefined} onClick={() => choose(id)}>
                <Icon name={kind === 'project' ? 'site' : 'box'} />
                <span>{name}</span>
                <Icon name="chevron" />
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}
