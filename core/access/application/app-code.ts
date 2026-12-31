import { createHmac, timingSafeEqual } from 'node:crypto';

const STEP_MS = 30_000;

/** The six digits that an application of codes shows in that half minute (RFC 6238). */
function codeAt(step: number, secret: string): Buffer {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', secret).update(counter).digest();
  const number = hash.readUInt32BE(hash[19]! & 15) & 0x7fffffff;
  return Buffer.from(String(number % 1_000_000).padStart(6, '0'));
}

/** Which half minute shows this code: now, or the one before or after for a clock that is not exact. The library only says if it is valid, and to use each code once we need to know which one it was. */
export function stepOf(code: string, secret: string, now = Date.now()): number | undefined {
  const step = Math.floor(now / STEP_MS);
  const written = Buffer.from(code);
  return [step, step - 1, step + 1].find((one) => one >= 0 && written.length === 6 && timingSafeEqual(codeAt(one, secret), written));
}
