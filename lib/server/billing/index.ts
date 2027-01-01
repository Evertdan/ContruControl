import { fakeBilling, type FakeBilling } from './fake';
import type { BillingProvider } from './provider';
import { stripeBilling } from './stripe';

// Next.js can load this file more than once; every copy must see the same subscriptions.
const shared = globalThis as { ccFakeBilling?: FakeBilling };

/** Nothing until its keys exist: the app works the same, and says that a plan cannot be paid yet. The fake one gives plans for free, so it needs a test environment. */
export function billingProvider(): BillingProvider | undefined {
  const { BILLING_SECRET_KEY: key, BILLING_WEBHOOK_SECRET: secret, APP_URL: appUrl = '', DEMO_DATA } = process.env;
  if (!key || !secret) return undefined;
  if (key !== 'fake') return stripeBilling({ key, secret, appUrl });
  return DEMO_DATA === 'yes' ? (shared.ccFakeBilling ??= fakeBilling({ secret, appUrl, isInstant: true })) : undefined;
}
