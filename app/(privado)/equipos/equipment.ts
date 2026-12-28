import type { Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import type { Photo } from '../inventario/photos';
import { money } from '../finanzas/movement-status';

export type Status = 'active' | 'failure' | 'maintenance' | 'inactive' | 'in_transit';
export type Severity = 'minor' | 'medium' | 'critical';
export type Failure = { id: string; failure_type: string; severity: Severity; description: string; reported_at: string; reported_by: string | null; photos?: Photo[] };
/** Each one is null without the hours that it is divided by. */
export type HourlyCost = { base_cents: number | null; operator_cents: number | null; fuel_cents: number; total_cents: number | null };
/** What it costs only comes for who sees costs. */
export type Equipment = {
  id: string; version: number; archived_at: string | null; name: string; kind: 'machinery' | 'vehicle'; ownership: 'owned' | 'rented'; status: Status; meter_unit: 'hours' | 'km'; meter_value: string; next_maintenance_meter: string;
  monthly_hours: string; maintenance_interval: string; fuel_liters_per_hour: string; operator_employee_id: string | null; operator: string | null; project_id: string | null; project: string | null; failures: Failure[];
  monthly_cost_cents?: number; fuel_price_cents?: number; hourly_cost?: HourlyCost;
};

export const states: Record<Status, { tone: Tone; icon: IconName; label: string }> = {
  active: { tone: 'success', icon: 'check', label: 'Operando' },
  failure: { tone: 'error', icon: 'warning', label: 'Con falla' },
  maintenance: { tone: 'warning', icon: 'machine', label: 'En mantenimiento' },
  inactive: { tone: 'neutral', icon: 'minus', label: 'Inactivo' },
  in_transit: { tone: 'info', icon: 'truck', label: 'En tránsito' },
};
export const failureTypes: Record<string, string> = { mechanical: 'Mecánica', electrical: 'Eléctrica', hydraulic: 'Hidráulica', other: 'Otra' };
/** The question of the phone: «¿Puede seguir trabajando?». */
export const canWork: Record<Severity, string> = { minor: 'Sí', medium: 'Con cuidado', critical: 'No' };

/** `2,500 h` or `85,000 km`. */
export const meterOf = (value: string | number, { meter_unit }: Pick<Equipment, 'meter_unit'>): string => `${Number(value).toLocaleString('es-MX')} ${meter_unit === 'km' ? 'km' : 'h'}`;
export const placeOf = ({ project }: Equipment): string => project ?? 'Sin obra';
export const ownershipOf = ({ ownership }: Equipment): string => (ownership === 'owned' ? 'Propio' : 'Rentado');
/** Without hours in a month nobody can say what an hour costs. */
export const perHour = (cents: number | null | undefined): string => (cents === null || cents === undefined ? 'Sin datos' : money(cents));
export function serviceOf(one: Equipment): { isDue: boolean; text: string } {
  const left = Number(one.next_maintenance_meter) - Number(one.meter_value);
  return { isDue: left <= 0, text: left > 0 ? `Faltan ${meterOf(left, one)}.` : left === 0 ? 'Le toca ahora.' : `Se pasó por ${meterOf(-left, one)}.` };
}
