import { permissions, type Action, type Role } from '@/core/shared/permissions';
import type { IconName } from '../ui/icon';

export type Destination = { label: string; href: string; icon: IconName; detail?: string };
type Guarded = Destination & { needs: Action };

const home: Destination = { label: 'Inicio', href: '/inicio', icon: 'grid' };
const more: Destination = { label: 'Más', href: '/menu', icon: 'menu' };
const settings: Destination = { label: 'Ajustes', href: '/ajustes', icon: 'sliders' };
const profile: Destination = { label: 'Mi perfil', href: '/ajustes/perfil', icon: 'user' };

/** The modules in the order of the desktop bar. */
const modules: Guarded[] = [
  { label: 'Clientes', href: '/clientes', icon: 'user', needs: 'client.read' },
  { label: 'Cotizaciones', href: '/cotizaciones', icon: 'file', needs: 'quote.read' },
  { label: 'Obras', href: '/proyectos', icon: 'site', needs: 'project.read' },
  { label: 'Finanzas', href: '/finanzas', icon: 'wallet', needs: 'expense.read' },
  { label: 'Personal', href: '/personal', icon: 'people', needs: 'worker.read' },
  { label: 'Bitácoras', href: '/bitacoras', icon: 'tasks', needs: 'daily_log.read' },
  { label: 'Estimaciones', href: '/estimaciones', icon: 'receipt', needs: 'estimate.read' },
  { label: 'Proveedores', href: '/proveedores', icon: 'truck', needs: 'supplier.read' },
  { label: 'Pedidos', href: '/pedidos', icon: 'cart', needs: 'order.read' },
  { label: 'Inventario', href: '/inventario', icon: 'box', needs: 'inventory.read' },
  { label: 'Equipos', href: '/equipos', icon: 'machine', needs: 'equipment.read' },
  { label: 'Simulador', href: '/simulador', icon: 'calculator', needs: 'simulator.use' },
  { label: 'Reportes', href: '/reportes', icon: 'chart', needs: 'project.read_costs' },
];

/** What the central button offers, in its order. */
const actions: (Guarded & { tone: 'primary' | 'success' | 'neutral' })[] = [
  { label: 'Gasto', detail: 'Foto del ticket y listo', href: '/finanzas/gasto', icon: 'wallet', needs: 'expense.create', tone: 'primary' },
  { label: 'Cobro', detail: 'De una cuenta por cobrar', href: '/finanzas/cobro', icon: 'wallet', needs: 'income.create', tone: 'success' },
  { label: 'Pase de lista', detail: 'Quién trabajó hoy', href: '/personal/lista', icon: 'people', needs: 'attendance.write', tone: 'neutral' },
  { label: 'Bitácora', detail: 'Actividades, clima y fotos', href: '/bitacoras/nueva', icon: 'tasks', needs: 'daily_log.create', tone: 'neutral' },
  { label: 'Pedido', detail: 'A un proveedor', href: '/pedidos/nuevo', icon: 'cart', needs: 'order.create', tone: 'neutral' },
];

const allowed = <T extends Guarded>(role: Role, list: T[]) => list.filter(({ needs }) => permissions[needs][role]);
/** A resident only sees the expenses they captured. */
const named = (role: Role) => allowed(role, modules).map((module) => (role === 'resident' && module.needs === 'expense.read' ? { ...module, label: 'Mis gastos' } : module));

export const quickActions = (role: Role) => allowed(role, actions);

/** The four places of the phone bar, two on each side of the central button. */
export function tabs(role: Role): [Destination, Destination, Destination, Destination] {
  if (role === 'resident') return [home, { label: 'Lista', href: '/personal/lista', icon: 'people' }, { label: 'Bitácora', href: '/bitacoras', icon: 'tasks' }, more];
  return [home, { label: 'Cotizar', href: '/cotizaciones', icon: 'file' }, { label: 'Finanzas', href: '/finanzas', icon: 'wallet' }, more];
}

export const sideBar = (role: Role): Destination[] => [home, ...named(role), settings];

const sectionOf = (href: string) => href.split('/')[1];

/** "Más" shows what the phone bar does not. */
export function menu(role: Role): Destination[] {
  const inBar = new Set(tabs(role).map(({ href }) => sectionOf(href)));
  return [...named(role).filter(({ href }) => !inBar.has(sectionOf(href))), role === 'resident' ? profile : settings];
}

/** The most specific place that contains the address. */
export function currentPlace(places: Destination[], pathname: string): string | undefined {
  const inside = places.filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`));
  return inside.toSorted((a, b) => b.href.length - a.href.length)[0]?.href;
}

/** The lists of Finanzas are inside another screen and keep the phone bar, as in the design. For a resident, `/finanzas` is one of them. */
const listsWithBar = ['/finanzas', '/finanzas/cobro', '/finanzas/pagar', '/finanzas/movimientos'];
export const keepsBar = (pathname: string) => listsWithBar.includes(pathname);

/** The place of the phone bar to mark. What is not in the bar was reached from "Más". */
export function currentTab(role: Role, pathname: string): string | undefined {
  const place = currentPlace([...tabs(role), ...menu(role)], pathname);
  return !place || tabs(role).some(({ href }) => href === place) ? place : more.href;
}

export const roleNames: Record<Role, string> = { admin: 'Admin', manager: 'Gerente', resident: 'Residente', accountant: 'Contador' };
