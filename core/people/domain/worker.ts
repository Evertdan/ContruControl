export const workerStatuses = { active: 'Activo', resting: 'En descanso', sick: 'Enfermo', injured: 'Lesionado', terminated: 'Baja' } as const;
export type WorkerStatus = keyof typeof workerStatuses;

/** To start with. Each company adds its own by writing them. */
export const initialCategories = {
  site: ['Ayudante', 'Oficial albañil', 'Fierrero', 'Electricista', 'Maestro de obra'],
  office: [] as string[],
};
export type WorkerKind = keyof typeof initialCategories;
