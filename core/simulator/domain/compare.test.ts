import { expect, test } from 'vitest';
import { compare } from './compare';

const [slab, wall] = [{ name: 'Losa de concreto', margin_bp: 2500 }, { name: 'Muro de tabique', margin_bp: 2200 }];

test('the slab leaves three points more than the wall', () => {
  expect(compare([wall, slab])).toEqual({ best: slab, points: 3 });
});

test('nobody wins a tie, nor alone', () => {
  expect([compare([slab, { ...wall, margin_bp: 2500 }]), compare([slab, { ...wall, margin_bp: 2498 }]), compare([slab]), compare([])]).toEqual([undefined, undefined, undefined, undefined]);
});
