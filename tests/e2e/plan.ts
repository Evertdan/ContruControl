import type { Page } from '@playwright/test';
import type { Subscription as Shown } from '@/app/(privado)/ajustes/plan/subscription';
import type { Payment } from '@/app/(privado)/ajustes/plan/payments';
import type { getPayments } from '@/core/billing/application/hire';
import type { getSubscription } from '@/core/billing/application/subscription';

/** What the server really answers: if it changes, these tests stop compiling. */
export type Subscription = Awaited<ReturnType<typeof getSubscription>>;
export type Payments = Awaited<ReturnType<typeof getPayments>>;
/** The screens read the same. */
export const asShown = (one: Subscription): Shown => one;
export const asListed = ({ items }: Payments): Payment[] => items;

const text = (name: string, total: string) => `Autorizo que se cobren cada mes a mi tarjeta ${total}, IVA incluido, por el plan ${name}, desde el 19 ene 2030. Puedo cancelar en la app en cualquier momento y sin penalización: ya no habrá más cobros y el servicio sigue hasta el final del mes pagado.`;
const plans: Subscription['plans'] = [
  { id: 'independent', name: 'Independiente', about: 'Para quien empieza a ordenar su obra.', price_cents: 399_00, tax_cents: 63_84, total_cents: 462_84, users: 2, projects: 4, consent_text: text('Independiente', '$462.84') },
  { id: 'builder', name: 'Constructora', about: 'Para varias obras y equipo en campo.', price_cents: 1_199_00, tax_cents: 191_84, total_cents: 1_390_84, users: 10, projects: 15, consent_text: text('Constructora', '$1,390.84') },
  { id: 'company', name: 'Empresa', about: 'Para constructoras con más personal.', price_cents: 2_999_00, tax_cents: 479_84, total_cents: 3_478_84, users: 30, projects: null, consent_text: text('Empresa', '$3,478.84') },
];
const day = '2030-01-19T18:00:00Z';
/** Without the keys of the provider, as every installation is today. */
export const trial: Subscription = {
  plan: 'trial', status: 'trialing', trial_ends_at: day, current_period_ends_at: null, grace_ends_at: null, read_only_since: null, closes_at: null, trial_days_left: 18,
  limits: { users: 10, projects: 15 }, usage: { users: 3, projects: 4 }, plans, can_pay: false, is_hired: false, hired_price: null, first_charge_at: day, next_plan: null, keep: null, next_charge_at: null, postponed_charge: null,
};
export const open: Subscription = { ...trial, can_pay: true };
export const active: Subscription = { ...open, plan: 'builder', status: 'active', trial_days_left: null, is_hired: true, hired_price: { subtotal_cents: 1_199_00, tax_cents: 191_84, total_cents: 1_390_84 }, current_period_ends_at: day, next_charge_at: day };
/** Hired when it cost less: today's plans say another price. */
export const older: Subscription = { ...active, hired_price: { subtotal_cents: 1_000_00, tax_cents: 160_00, total_cents: 1_160_00 } };
export const cancelled: Subscription = { ...active, status: 'cancelled', next_charge_at: null, keep: { plan: 'builder', ...active.hired_price!, next_charge_at: day, consent_text: `Mi plan sigue siendo Constructora. ${text('Constructora', '$1,390.84')}` } };
/** The period that nobody paid started the 5th. */
export const owed: Subscription = { ...active, status: 'past_due', current_period_ends_at: '2026-12-29T18:00:00Z', first_charge_at: '2026-12-29T18:00:00Z', grace_ends_at: '2030-01-12T18:00:00Z', next_charge_at: null };
export const stopped: Subscription = { ...owed, status: 'read_only', grace_ends_at: '2027-01-05T18:00:00Z', read_only_since: '2027-01-05T18:00:00Z' };
export const ended: Subscription = { ...open, status: 'read_only', trial_days_left: null, read_only_since: '2026-12-20T18:00:00Z', first_charge_at: null };
export const paid: Payments = { items: [{ id: '0c6f2a0e-5f0b-4a53-9a39-0f8d1f6d2a11', subtotal_cents: 1_199_00, tax_cents: 191_84, total_cents: 1_390_84, paid_at: '2026-12-19T18:00:00Z', period_starts_at: '2026-12-19T18:00:00Z', period_ends_at: '2027-01-19T18:00:00Z' }] };

export const refusal = (status: number, code: string, message: string, fields: Record<string, string> = {}) => ({ status, json: { error: { code, message, fields } } });
export const checkout = '**/api/settings/subscription/checkout';
export const cancel = '**/api/settings/subscription/cancel';
export const refresh = '**/api/settings/subscription/refresh';
/** `now` can be changed later: it is what the next answer says. `asked` counts when the provider was asked. */
export async function enter(page: Page, first: Subscription, { role = 'admin', path = '/ajustes/plan', payments = { items: [] } as Payments } = {}) {
  const server = { now: first, looks: 0, asked: 0 };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], read_only_since: null, timezone: 'America/Mexico_City', limits: {} } } }));
  await page.route('**/api/settings/subscription', (route) => { server.looks += 1; return route.fulfill({ json: server.now }); });
  await page.route(refresh, (route) => { server.asked += 1; return route.fulfill({ json: server.now }); });
  await page.route('**/api/settings/subscription/payments', (route) => (role === 'admin' ? route.fulfill({ json: payments }) : route.fulfill(refusal(403, 'FORBIDDEN', 'No tienes permiso.'))));
  await page.goto(path);
  return server;
}
