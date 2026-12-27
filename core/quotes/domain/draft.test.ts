import { expect, test } from 'vitest';
import { bodyOf, newDraft, step } from './draft.ts';

test('what is written travels as the server reads it', () => {
  const draft = { ...newDraft('q'), client: { id: 'c', name: 'García' }, project_name: 'Casa', surface_m2: ' 1,200.50 ', levels: '2' };
  expect(bodyOf(draft)).toMatchObject({ client_id: 'c', project_name: 'Casa', surface_m2: '1200.50', levels: 2 });
  expect(bodyOf({ ...draft, client: undefined, surface_m2: '', levels: '' })).toMatchObject({ client_id: null, surface_m2: null, levels: null });
});

test('the buttons add and take away, but not below the minimum', () => {
  expect([step('120.5', 10, 0), step('0.3', -0.1, 0), step('3', -10, 0), step('', 1, 1), step('dos', 1, 1)]).toEqual(['130.5', '0.2', '0', '1', '1']);
});
