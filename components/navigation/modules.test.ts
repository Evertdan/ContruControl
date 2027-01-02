import { expect, test } from 'vitest';
import { roles } from '@/core/shared/permissions';
import { currentPlace, currentTab, keepsBar, menu, quickActions, sideBar, tabs } from './modules';

const labels = (list: { label: string }[]) => list.map(({ label }) => label);

test('the phone bar follows the guide', () => {
  for (const role of ['admin', 'manager', 'accountant'] as const) expect(labels(tabs(role))).toEqual(['Inicio', 'Cotizar', 'Finanzas', 'Más']);
  expect(labels(tabs('resident'))).toEqual(['Inicio', 'Lista', 'Bitácora', 'Más']);
});

test('the central button only offers what the role can do', () => {
  expect(labels(quickActions('admin'))).toEqual(['Gasto', 'Cobro', 'Pase de lista', 'Bitácora', 'Pedido']);
  expect(quickActions('manager')).toEqual(quickActions('admin'));
  expect(labels(quickActions('resident'))).toEqual(['Gasto', 'Pase de lista', 'Bitácora', 'Pedido']);
  expect(labels(quickActions('accountant'))).toEqual(['Gasto', 'Cobro']);
});

test('the menu only shows the modules of the role', () => {
  expect(labels(menu('admin'))).toEqual(['Clientes', 'Obras', 'Personal', 'Bitácoras', 'Estimaciones', 'Proveedores', 'Pedidos', 'Inventario', 'Equipos', 'Simulador', 'Reportes', 'Ajustes']);
  expect(labels(menu('resident'))).toEqual(['Obras', 'Mis gastos', 'Estimaciones', 'Proveedores', 'Pedidos', 'Inventario', 'Equipos', 'Mi perfil']);
  expect(labels(menu('accountant'))).toEqual(['Clientes', 'Obras', 'Personal', 'Estimaciones', 'Proveedores', 'Pedidos', 'Inventario', 'Equipos', 'Reportes', 'Ajustes']);
});

test('no module is out of reach', () => {
  for (const role of roles) {
    const reached = new Set([...tabs(role), ...menu(role)].map(({ href }) => href.split('/')[1]));
    for (const { href } of sideBar(role)) expect(reached, `${role} ${href}`).toContain(href.split('/')[1]);
  }
});

test('the most specific place is the current one', () => {
  const resident = [...tabs('resident'), ...menu('resident')];
  expect(currentPlace(resident, '/personal/lista')).toBe('/personal/lista');
  expect(currentPlace(resident, '/pedidos/123')).toBe('/pedidos');
  expect(currentPlace(resident, '/inicio')).toBe('/inicio');
  expect(currentPlace(resident, '/pedidosx')).toBeUndefined();
});

test('the phone bar marks "Más" for what is only in the menu', () => {
  expect(currentTab('resident', '/personal/lista')).toBe('/personal/lista');
  expect(currentTab('resident', '/pedidos/123')).toBe('/menu');
  expect(currentTab('admin', '/personal/lista')).toBe('/menu');
  expect(currentTab('admin', '/menu')).toBe('/menu');
  expect(currentTab('admin', '/componentes')).toBeUndefined();
});

test('only the lists of Finanzas keep the phone bar inside another screen', () => {
  for (const path of ['/finanzas', '/finanzas/cobro', '/finanzas/pagar', '/finanzas/movimientos']) expect(keepsBar(path), path).toBe(true);
  for (const path of ['/finanzas/gasto', '/finanzas/cobro/123', '/finanzas/cobro/nueva', '/pedidos/nuevo']) expect(keepsBar(path), path).toBe(false);
});
