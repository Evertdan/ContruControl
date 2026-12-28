import { redirect } from 'next/navigation';

/** Until the index of the settings arrives with CC-106, the team is the only one. */
export default function SettingsPage() {
  redirect('/ajustes/equipo');
}
