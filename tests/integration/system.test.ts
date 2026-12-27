import { afterAll, expect, test } from 'vitest';
import { checkSystem } from '@/core/system/application/check-system';
import { createDatabase } from '@/db/client';

const db = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
const unreachable = createDatabase('postgresql://cc_app@127.0.0.1:1/none');
afterAll(() => Promise.all([db.$client.end(), unreachable.$client.end()]));

test('reports the real database as working', async () => expect(await checkSystem(db)).toEqual({ state: 'ok', checked_at: expect.any(String) }));
test('reports an unreachable database without failing', async () => expect((await checkSystem(unreachable)).state).toBe('down'));
