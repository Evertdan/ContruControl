import { formatDay } from '@/core/shared/dates';
import { money } from '../finanzas/movement-status';

export type Product = { id: string; supplier_id: string; supplier: string; material_id: string | null; name: string; unit: string; category: string | null; current_price_cents: number; is_fuel: boolean; version: number; archived_at: string | null };
export type Move = { priced_on: string; change_cents: number | null };

export const moved = (change: number | null) => (change === null ? 'Primer precio' : change === 0 ? 'Sin cambio' : `${change > 0 ? 'Subió' : 'Bajó'} ${money(Math.abs(change))}`);
/** «Subió $10.00 el 20 ene 2026.» */
export const lastMove = ({ priced_on, change_cents }: Move) => (change_cents === null ? `Registrado el ${formatDay(priced_on)}` : change_cents === 0 ? `Sin cambio al ${formatDay(priced_on)}` : `${moved(change_cents)} el ${formatDay(priced_on)}`);
