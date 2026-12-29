import type { Metadata } from 'next';
import { CaptureLog } from './capture-log';

export const metadata: Metadata = { title: 'Bitácora · ContruControl' };

export default function CaptureLogPage() {
  return <CaptureLog />;
}
