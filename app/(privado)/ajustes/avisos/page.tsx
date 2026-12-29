import type { Metadata } from 'next';
import { NoticeSettings } from './notice-settings';

export const metadata: Metadata = { title: 'Notificaciones · ContruControl' };

export default function NoticeSettingsPage() {
  return <NoticeSettings />;
}
