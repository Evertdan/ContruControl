const places: Record<string, string> = {
  asset: '/inventario/herramienta', client: '/clientes', daily_log: '/bitacoras', employee: '/personal', equipment: '/equipos', estimate: '/estimaciones', expense: '/finanzas', income: '/finanzas', material: '/inventario',
  payroll_item: '/personal/nomina/recibo', payroll_period: '/personal/nomina', project: '/proyectos', purchase_order: '/pedidos', quote: '/cotizaciones', payable: '/finanzas/pagar', receivable: '/finanzas/cobro', product: '/proveedores/producto', supplier: '/proveedores',
};

/** The screen of a record, for the ones that have their own. */
export function placeOf(type: string, id: string, projectId?: string | null): string | undefined {
  if (type === 'account') return '/ajustes/cuenta';
  if (type === 'budget_category') return projectId ? `/proyectos/${projectId}/presupuesto/${id}` : undefined;
  return places[type] && `${places[type]}/${id}`;
}
