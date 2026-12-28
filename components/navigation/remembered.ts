import type { Organization } from './member';

export type Me = { user_id: string; profile: { name: string } | null; organization: Organization | null };
/** The screens that work without a signal. Each module adds its own. */
export const offlinePages = ['/inicio', '/cotizaciones/nueva', '/finanzas', '/finanzas/gasto', '/pendientes', '/pendientes/gasto', '/menu', '/ayuda', '/personal/lista', '/personal/lista/comparar', '/bitacoras', '/bitacoras/nueva', '/bitacoras/comparar', '/pedidos/nuevo', '/pedidos/recibir', '/inventario/usar', '/inventario/trasladar', '/equipos/falla', '/equipos/uso'];
const place = 'cc_member';

/** Who used the app last on this phone, or nobody after the session or the access ends. A browser that keeps nothing only loses this. */
export function remember(me: Me | null): void {
  try {
    if (me) localStorage.setItem(place, JSON.stringify({ user_id: me.user_id, profile: me.profile && { name: me.profile.name }, organization: me.organization }));
    else localStorage.removeItem(place);
  } catch { /* private mode or no space */ }
}

/** The session ended. Whoever finds out first forgets the person: the phone must not open again as them without a signal. */
export function goToSignIn(): void {
  remember(null);
  window.location.replace('/entrar');
}

export function recall(): Me | null {
  try { return JSON.parse(localStorage.getItem(place) ?? 'null'); } catch { return null; }
}
