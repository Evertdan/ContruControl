'use client';
import { useRouter } from 'next/navigation';
import { useRef } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { Editor, type EditorHandle } from '../editor';

export function NewSimulation() {
  const router = useRouter();
  const editor = useRef<EditorHandle>(null);
  const save = <Button onClick={() => editor.current?.save()}>Guardar</Button>;
  return (
    <Screen title="Nueva simulación" subtitle="¿Me conviene este precio?" back="/simulador" needs="simulator.use" action={save} footer={<div className="cc-row cc-row--fill">{save}</div>}>
      <Editor ref={editor} onSaved={(id) => router.replace(`/simulador/${id}`)} />
    </Screen>
  );
}
