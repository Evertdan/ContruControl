

/** To start with. Each company adds its own by writing them. */
export const initialCategories = {
  site: ['Ayudante', 'Oficial albañil', 'Fierrero', 'Electricista', 'Maestro de obra'],
  office: [] as string[],
};
export type WorkerKind = keyof typeof initialCategories;
