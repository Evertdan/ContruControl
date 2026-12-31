import type { Page } from '@playwright/test';

export const housing = '¿Es para vivienda?';
export const builder = '¿Tu empresa hace la construcción o la ampliación con mano de obra y materiales?';
export const answer = (page: Page, question: string, option: 'Sí' | 'No') => page.getByRole('group', { name: question }).getByText(option, { exact: true }).click();
