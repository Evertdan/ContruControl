import type { Metadata } from 'next';
import { Profile } from './profile';

export const metadata: Metadata = { title: 'Mi perfil · ContruControl' };

export default function ProfilePage() {
  return <Profile />;
}
