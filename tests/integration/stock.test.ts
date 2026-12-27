import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { createCompany, reason } from './fixtures';

const app = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
beforeAll(() => applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!));
afterAll(() => app.$client.end());

test('stock is what came in minus what went out, and other companies cannot see it', async () => {
  const [owner, stranger] = [await createCompany(app), await createCompany(app)];
  const [material, warehouse, movement] = [randomUUID(), randomUUID(), randomUUID()];
  await owner.run(async (tx) => {
    await tx.execute(sql`insert into materials (id, organization_id, created_by, name, unit) values (${material}, ${owner.id}, 'user', 'Cemento', 'bulto')`);
    await tx.execute(sql`insert into inventory_locations (id, organization_id, created_by, name, kind) values (${warehouse}, ${owner.id}, 'user', 'Bodega', 'warehouse')`);
    await tx.execute(sql`insert into stock_movements (id, organization_id, created_by, material_id, type, to_location_id, quantity, occurred_on, reason) values (${movement}, ${owner.id}, 'user', ${material}, 'adjustment', ${warehouse}, 10, '2026-01-05', 'Conteo inicial')`);
    await tx.execute(sql`insert into stock_movements (id, organization_id, created_by, material_id, type, from_location_id, quantity, occurred_on) values (${randomUUID()}, ${owner.id}, 'user', ${material}, 'consumption', ${warehouse}, 2.5, '2026-01-06')`);
  });
  const stock = sql`select material_id, quantity from material_stock`;
  expect((await owner.run((tx) => tx.execute(stock))).rows).toEqual([{ material_id: material, quantity: '7.5000' }]);
  expect((await stranger.run((tx) => tx.execute(stock))).rows).toEqual([]);
  expect(await reason(owner.run((tx) => tx.execute(sql`update stock_movements set quantity = 1 where id = ${movement}`)))).toBe('IMMUTABLE_RECORD');
});
