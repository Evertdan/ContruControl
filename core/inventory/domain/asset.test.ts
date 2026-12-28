import { expect, test } from 'vitest';
import { canPass, type AssetStatus } from './asset';

const all: AssetStatus[] = ['available', 'in_use', 'in_transit', 'rented', 'in_repair', 'retired'];
test.each<[AssetStatus, AssetStatus[]]>([
  ['available', all], ['in_use', ['available', 'in_use', 'in_transit', 'in_repair', 'retired']], ['in_transit', ['available', 'in_use']],
  ['rented', ['available', 'in_repair', 'retired']], ['in_repair', ['available', 'retired']], ['retired', []],
])('a tool that is %s can pass only to what the guide says', (from, expected) => {
  expect(all.filter((to) => canPass(from, to))).toEqual(expected);
});
