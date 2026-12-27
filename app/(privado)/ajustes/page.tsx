import type { Metadata } from 'next';
import { Settings } from './settings';

export const metadata: Metadata = { title: 'Ajustes · ContruControl' };

export default function SettingsPage() {
  return <Settings />;
}
