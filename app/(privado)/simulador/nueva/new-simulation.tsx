'use client';
import { useRouter } from 'next/navigation';
import { Screen } from '@/components/navigation/screen';
import { Editor } from '../editor';

export function NewSimulation() {
  const router = useRouter();
  return <Screen title="Nueva simulación" subtitle="¿Me conviene este precio?" back="/simulador" needs="simulator.use"><Editor onSaved={(id) => router.replace(`/simulador/${id}`)} /></Screen>;
}
