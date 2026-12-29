'use client';
import { useState } from 'react';
import { useSend } from '../use-send';

const failed = 'No pudimos subir el archivo. Revisa tu conexión e intenta de nuevo.';

/** Sends a file now, without the queue of the phone. Its `id` stays between tries, so it is saved once. */
export function useUpload() {
  const { busy, problem, send } = useSend();
  const [isSending, setIsSending] = useState(false);
  const [failure, setFailure] = useState<string>();
  /** `more` says what it belongs to, and when and where it was taken. */
  async function upload(id: string, file: File, more: object = {}): Promise<boolean> {
    setFailure(undefined);
    setIsSending(true);
    try {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
      const asked = await send<{ upload?: { url: string; headers: Record<string, string> } | null }>('POST', '/api/files', { id, name: file.name, type: file.type, size: file.size, sha256, ...more });
      if (!asked) return false;
      if (!asked.upload) return true; // it had arrived, and only the answer was lost
      const answer = await fetch(asked.upload.url, { method: 'PUT', headers: asked.upload.headers, body: file, signal: AbortSignal.timeout(60_000) });
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      return Boolean(await send('POST', `/api/files/${id}/complete`));
    } catch {
      setFailure(failed);
      return false;
    } finally {
      setIsSending(false);
    }
  }
  return { isUploading: busy || isSending, uploadProblem: failure ?? problem?.message, upload };
}
