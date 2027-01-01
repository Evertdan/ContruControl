import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { announceRenewals } from '@/core/billing/application/announce-renewals';
import { reconcilePlans } from '@/core/billing/application/stop-and-review';
import { watchAll } from '@/core/notifications/application/watch';
import { expireAllQuotes } from '@/core/quotes/application/expire';
import { runTasks } from './run-tasks';
import { startTasks } from './start-tasks';

const base = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('@/db/client', () => ({ database: () => base }));
vi.mock('./run-tasks', () => ({ runTasks: vi.fn(async () => {}) }));
vi.mock('@/core/notifications/application/watch', () => ({ watchAll: vi.fn(async () => {}) }));
vi.mock('@/core/quotes/application/expire', () => ({ expireAllQuotes: vi.fn(async () => {}) }));
vi.mock('@/core/sync/application/pull', () => ({ forgetOldChanges: vi.fn(async () => {}) }));
vi.mock('@/core/billing/application/announce-renewals', () => ({ announceRenewals: vi.fn(async () => {}), sendRenewalMail: vi.fn() }));
vi.mock('@/core/billing/application/stop-and-review', () => ({ reconcilePlans: vi.fn(async () => {}) }));
vi.mock('@/core/account/application/close-account', () => ({ eraseClosedAccounts: vi.fn(async () => {}) }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

test('the first work of the day waits for the base to answer, and the queue does not', async () => {
  base.execute.mockRejectedValueOnce(new Error('timeout')).mockRejectedValueOnce(new Error('timeout')).mockResolvedValue({ rows: [] });
  void startTasks();
  await vi.advanceTimersByTimeAsync(500);
  expect(runTasks).toHaveBeenCalledWith(base, undefined, expect.objectContaining({ 'two-steps.mail': expect.any(Function) }));
  expect(expireAllQuotes).not.toHaveBeenCalled();
  expect(watchAll).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(expireAllQuotes).toHaveBeenCalledTimes(1);
  expect(watchAll).toHaveBeenCalledTimes(1);
  expect(reconcilePlans).toHaveBeenCalledTimes(1);
  expect(announceRenewals).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(announceRenewals).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(86_400_000); // and again the next day
  expect(reconcilePlans).toHaveBeenCalledTimes(2);
});

test('a base that never answers does not hide it: the work starts and reports its own failure', async () => {
  base.execute.mockRejectedValue(new Error('timeout'));
  void startTasks();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(expireAllQuotes).toHaveBeenCalledTimes(1);
  expect(watchAll).toHaveBeenCalledTimes(1);
});
