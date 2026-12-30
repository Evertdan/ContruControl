import type { Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import { toPercent } from '@/core/shared/percent';

/** `margin_bp` is over the sale: 1520 = 15.20 %. */
export type Listed = { id: string; name: string; price_cents: number; cost_cents: number; target_margin: string; margin_bp: number; quote_id: string | null; version: number };
export type Item = { description: string; unit: string; quantity: string; unit_cost_cents: number };
export type WholeSimulation = Omit<Listed, 'margin_bp'> & { description: string | null; items: Item[]; result: { reaches_target: boolean } };

/** With one decimal, as in the comparison. */
export const marginOf = (bp: number): string => `${(Math.round(bp / 10) / 10).toFixed(1)} %`;
/** Rounded, a margin may look like its goal without reaching it: only the exact amounts say so. */
export function goalOf({ margin_bp, target_margin }: Pick<Listed, 'margin_bp' | 'target_margin'>, reaches = margin_bp >= Number(target_margin) * 10_000): { tone: Tone; icon: IconName; label: string } {
  if (margin_bp < 0) return { tone: 'error', icon: 'warning', label: 'Pierdes' };
  return reaches ? { tone: 'success', icon: 'check', label: 'En meta' } : { tone: 'warning', icon: 'warning', label: `Abajo de ${toPercent(target_margin)} %` };
}
