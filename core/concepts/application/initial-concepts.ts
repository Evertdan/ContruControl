import type { ConceptFields } from '@/db/concepts';

/** The concepts that guide 06 lists, with their cost in cents. The owner reviews every price. */
export const initialConcepts: ConceptFields[] = [
  { category: 'Cimentación', name: 'Excavación', unit: 'm³', cost_cents: 18000 },
  { category: 'Cimentación', name: 'Plantilla de concreto', unit: 'm²', cost_cents: 12000 },
  { category: 'Cimentación', name: 'Zapatas', unit: 'm³', cost_cents: 280000 },
  { category: 'Cimentación', name: 'Contratrabes', unit: 'ml', cost_cents: 65000 },
  { category: 'Estructura', name: 'Columnas', unit: 'pza', cost_cents: 350000 },
  { category: 'Estructura', name: 'Trabes', unit: 'ml', cost_cents: 85000 },
  { category: 'Estructura', name: 'Losa', unit: 'm²', cost_cents: 120000 },
  { category: 'Muros', name: 'Muro de tabique', unit: 'm²', cost_cents: 45000 },
  { category: 'Muros', name: 'Muro de block', unit: 'm²', cost_cents: 38000 },
  { category: 'Muros', name: 'Castillos', unit: 'ml', cost_cents: 28000 },
];
