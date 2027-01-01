import { z } from 'zod';
import type { Notice } from './provider';
import { verifySignature } from './signature';

const subscription = z.string().regex(/^sub_\w+$/);
const event = z.object({ id: z.string().regex(/^evt_\w+$/).max(255), data: z.object({ object: z.unknown() }) });
/** The kinds of record that speak of a subscription. */
const about = z.union([
  z.object({ object: z.literal('subscription'), id: subscription }).transform(({ id }) => id),
  z.object({ object: z.literal('checkout.session'), subscription }).transform((one) => one.subscription),
  // The difference of an upgrade is an invoice apart, that says it in our own field.
  z.object({ object: z.literal('invoice'), metadata: z.object({ upgrade: z.string(), subscription }) }).transform(({ metadata }) => metadata.subscription),
  z.object({ object: z.literal('invoice'), parent: z.object({ subscription_details: z.object({ subscription }) }) }).transform(({ parent }) => parent.subscription_details.subscription),
]);

export function readNotice(body: Uint8Array, signature: string | null, secret: string, now: Date): Notice | undefined {
  if (!verifySignature(body, signature, secret, now)) return undefined;
  try {
    const { id, data } = event.parse(JSON.parse(new TextDecoder().decode(body)));
    return { id, subscriptionId: about.safeParse(data.object).data ?? null };
  } catch {
    return undefined;
  }
}
