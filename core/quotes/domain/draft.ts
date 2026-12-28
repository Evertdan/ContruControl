/** What a person writes while they quote, as text. The server reads it again and calculates every amount. */
export type Draft = {
  id: string;
  /** Empty until it is saved for the first time. */
  version?: number;
  client?: { id: string; name: string };
  template?: { id: string; name: string };
  project_name: string;
  surface_m2: string;
  levels: string;
};

export const newDraft = (id: string): Draft => ({ id, project_name: '', surface_m2: '', levels: '1' });

/** `1,200.50` as the server reads it, or nothing when it is empty. */
const amount = (text: string) => text.replace(/[,\s]/g, '') || null;
const whole = (text: string) => { const value = amount(text); return value === null ? null : Number(value); };

/** Adds or takes away from what is written, without going below the minimum. */
export function step(text: string, by: number, min: number): string {
  const value = Number(amount(text) ?? 0);
  return Number.isFinite(value) ? String(Math.max(min, Math.round((value + by) * 10_000) / 10_000)) : String(min);
}

export const bodyOf = (draft: Draft) => ({
  client_id: draft.client?.id ?? null, project_name: draft.project_name, surface_m2: amount(draft.surface_m2), levels: whole(draft.levels),
  advance_rate: '0', markup_rate: '0', items: [],
});
