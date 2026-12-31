import type { Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import { priceForMargin } from '@/core/shared/money';
import { toPercent } from '@/core/shared/percent';
import type { Level } from '@/core/simulator/domain/simulate';

/** `margin_bp` is over the sale: 1520 = 15.20 %. */
export type Listed = { id: string; name: string; price_cents: number; cost_cents: number; target_margin: string; margin_bp: number; quote_id: string | null; version: number };
export type Item = { description: string; unit: string; quantity: string; unit_cost_cents: number };
export type WholeSimulation = Omit<Listed, 'margin_bp'> & { description: string | null; items: Item[]; result: { reaches_target: boolean } };

type Mark = { tone: Tone; icon: IconName; label: string };
/** How good a margin is by itself, whatever its goal: docs/modulos/14-simulador-costos.md, section 5. */
export const levels: Record<Level, Mark> = {
  danger: { tone: 'error', icon: 'warning', label: 'Margen muy bajo' },
  caution: { tone: 'warning', icon: 'clock', label: 'Aceptable mínimo' },
  good: { tone: 'success', icon: 'check', label: 'Buen margen' },
  excellent: { tone: 'success', icon: 'check', label: 'Margen ideal' },
};
/** With one decimal, as in the comparison. */
export const marginOf = (bp: number): string => `${(Math.round(bp / 10) / 10).toFixed(1)} %`;
/** Rounded, a margin may look like its goal without reaching it: only the exact amounts say so. */
export function goalOf({ margin_bp, cost_cents, price_cents, target_margin }: Pick<Listed, 'margin_bp' | 'cost_cents' | 'price_cents' | 'target_margin'>): Mark {
  if (margin_bp < 0) return { tone: 'error', icon: 'warning', label: 'Pierdes' };
  return BigInt(price_cents) >= priceForMargin(BigInt(cost_cents), target_margin) ? { tone: 'success', icon: 'check', label: 'En meta' } : { tone: 'warning', icon: 'clock', label: `Abajo de ${toPercent(target_margin)} %` };
}
