'use client';
import { useLoad } from '@/components/use-load';
import type { Place } from './stock';

/** The warehouses and the projects that this person reaches. */
export const usePlaces = (): Place[] => useLoad<{ data: Place[] }>('/api/inventory/locations?limit=100').data?.data ?? [];
