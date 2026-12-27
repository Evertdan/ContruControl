// Formats of docs/03-modelo-de-datos.md.
export const folioFormats = {
  quote: { prefix: 'COT', digits: 4 },
  transaction: { prefix: 'TRX', digits: 6 },
  purchaseOrder: { prefix: 'PED', digits: 4 },
  estimate: { prefix: 'EST', digits: 3 },
  dailyLog: { prefix: 'BIT', digits: 4 },
} as const;

export type FolioDocument = keyof typeof folioFormats;

export function formatFolio(document: FolioDocument, year: number, value: number): string {
  const { prefix, digits } = folioFormats[document];
  return `${prefix}-${year}-${String(value).padStart(digits, '0')}`;
}
