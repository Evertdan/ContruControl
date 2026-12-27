export type AssetStatus = 'available' | 'in_use' | 'in_transit' | 'rented' | 'in_repair' | 'retired';

/** The table «Herramienta» of docs/08-estados-y-flujos.md. */
const next: Record<AssetStatus, AssetStatus[]> = {
  available: ['in_use', 'in_transit', 'rented', 'in_repair', 'retired'],
  in_use: ['available', 'in_transit', 'in_repair', 'retired'],
  in_transit: ['available', 'in_use'],
  rented: ['available', 'in_repair', 'retired'],
  in_repair: ['available', 'retired'],
  retired: [],
};
/** One that is available or in use can change its place, or who has it, and stay the same. */
export const canPass = (from: AssetStatus, to: AssetStatus): boolean => next[from].includes(to) || (from === to && (from === 'available' || from === 'in_use'));
