import type { Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import { formatDay } from '@/core/shared/dates';
import { measure } from '@/core/shared/measure';

export type LevelStatus = 'negative' | 'low' | 'enough';
export type PlaceLevel = { location_id: string; name: string; kind: 'warehouse' | 'project'; quantity: string; minimum_quantity: string | null; status: LevelStatus };
/** What it is worth only comes for who sees costs. */
export type Stock = { id: string; name: string; unit: string; category: string | null; quantity: string; value_cents?: number; places: PlaceLevel[] };
export type Place = { id: string; name: string; kind: 'warehouse' | 'project'; project_id: string | null };

export const levels: Record<LevelStatus | 'none', { tone: Tone; icon: IconName; label: string }> = {
  negative: { tone: 'error', icon: 'warning', label: 'Negativo' },
  low: { tone: 'warning', icon: 'warning', label: 'Bajo' },
  enough: { tone: 'success', icon: 'check', label: 'Suficiente' },
  none: { tone: 'neutral', icon: 'minus', label: 'Sin existencias' },
};
const worst: LevelStatus[] = ['negative', 'low', 'enough'];
/** The worst of its places: one that is running out is not hidden by another that is full. */
/** Without any place, there is none of it and nobody said how much there should be. */
export const statusOf = (places: PlaceLevel[]): LevelStatus | 'none' => worst.find((status) => places.some((one) => one.status === status)) ?? 'none';

export type Movement = {
  id: string; type: 'reception' | 'consumption' | 'transfer' | 'adjustment'; material_id: string; material: string; unit: string; quantity: string; occurred_on: string; reason: string | null; author: string | null;
  from_location_id: string | null; from_name: string | null; to_location_id: string | null; to_name: string | null; order_id: string | null; order_folio: string | null;
};
export const kinds: Record<Movement['type'], { tone: Tone; icon: IconName; label: string }> = {
  reception: { tone: 'success', icon: 'download', label: 'Entrada' },
  consumption: { tone: 'neutral', icon: 'minus', label: 'Uso' },
  transfer: { tone: 'info', icon: 'truck', label: 'Traslado' },
  adjustment: { tone: 'warning', icon: 'sliders', label: 'Ajuste' },
};
const hidden = 'otra obra';
/** Where it happened. The name of a project that the person does not see does not come. */
export const whereOf = ({ type, from_name, to_name }: Movement) => (type === 'transfer' ? `De ${from_name ?? hidden} a ${to_name ?? hidden}` : (from_name ?? to_name ?? hidden));
/** Less only when it leaves for good: a transfer changes the place and not how much there is. */
export const signedQuantity = ({ type, from_location_id, quantity, unit }: Movement) => `${type === 'transfer' ? '' : from_location_id ? '−' : '+'}${measure(quantity, unit)}`;
export const notesOf = (one: Movement) => [one.type === 'transfer' && one.reason ? `lo llevó ${one.reason}` : one.reason, one.author].filter(Boolean).join(' · ');
export const detailOf = (one: Movement) => [formatDay(one.occurred_on), notesOf(one)].filter(Boolean).join(' · ');
