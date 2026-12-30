import { lacking } from '@/core/shared/measure';
import { dec, decimalText } from '@/core/shared/money';
import { amountOf } from './order-draft';

export type Pending = { id: string; unit: string; pending_quantity: string };
/** As the person writes it. Empty is nothing. */
export type LineArrived = { ok: string; damaged: string; reason: string };
type Reading = { /** Nothing while one of the two is wrong. */ missing?: string; isOver?: boolean; ok?: string; damaged?: string };

/** What is still missing after what is written, or whether it is more than what was missing. */
export function readLine({ pending_quantity }: Pick<Pending, 'pending_quantity'>, { ok, damaged }: LineArrived): Reading {
  const [good, bad] = [amountOf(ok || '0'), amountOf(damaged || '0')];
  if (good === undefined || bad === undefined) return {};
  const left = dec(pending_quantity) - dec(good) - dec(bad);
  // What came damaged still has to come.
  const missing = dec(pending_quantity) - dec(good);
  return { ok: good, damaged: bad, isOver: left < 0n, missing: decimalText(missing > 0n ? missing : 0n) };
}

/** What is wrong, by field, or the lines that arrived. */
export function readDelivery(lines: Pending[], written: Record<string, LineArrived>, acceptsExcess: boolean) {
  const wrong: Record<string, string> = {};
  const items = lines.flatMap((line) => {
    const one = written[line.id]!;
    const { ok, damaged, isOver } = readLine(line, one);
    if (ok === undefined || damaged === undefined) { wrong[line.id] = 'Escribe una cantidad, o déjala vacía si no llegó.'; return []; }
    if (isOver && !acceptsExcess) wrong[line.id] = Number(line.pending_quantity) > 0 ? `Solo ${lacking(line.pending_quantity, line.unit)}.` : 'Este material ya se recibió completo.';
    return ok === '0' && damaged === '0' ? [] : [{ order_item_id: line.id, ok_quantity: ok, damaged_quantity: damaged, reason: one.reason.trim() || null }];
  });
  if (items.length === 0 && Object.keys(wrong).length === 0) wrong.items = 'Escribe cuánto llegó de al menos un material.';
  return { wrong, items };
}
