/** The names are the ones of the API, and an empty value does not filter. */
export const noFilter = { type: '', status: '', category: '', project_id: '', budget_category_id: '', from: '', to: '', min_cents: '', max_cents: '' };
export type Filter = typeof noFilter;
