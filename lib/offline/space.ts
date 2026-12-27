/** Asks the browser not to erase the captures when the phone runs out of space. It may refuse. */
export const keepStorage = async (): Promise<boolean> => (await navigator.storage?.persist?.()) ?? false;

/** With little space left, the next photo might not fit. */
export async function isAlmostFull(): Promise<boolean> {
  const { usage = 0, quota = 0 } = (await navigator.storage?.estimate?.()) ?? {};
  return quota > 0 && usage / quota > 0.8;
}
