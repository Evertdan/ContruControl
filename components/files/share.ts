/** The content of a private file. Nothing if it could not be read. */
export async function download(address: string): Promise<Blob | undefined> {
  try {
    const answer = await fetch(address, { signal: AbortSignal.timeout(20_000) });
    return answer.ok ? await answer.blob() : undefined;
  } catch {
    return undefined;
  }
}

/** A file ready for the menu of the phone. Nothing if this phone cannot share it: then it is only downloaded. */
export function asShared(content: Blob, name: string, type: string): File | undefined {
  if (typeof navigator.share !== 'function') return undefined;
  const file = new File([content], name, { type });
  return navigator.canShare?.({ files: [file] }) ? file : undefined;
}

/** Downloads a file to share it, only on a phone that has a menu for that. */
export async function fileToShare(address: string, name: string, type: string): Promise<File | undefined> {
  const content = typeof navigator.share === 'function' ? await download(address) : undefined;
  return content && asShared(content, name, type);
}

/** Opens the menu of the phone. Says what went wrong, if anything did: closing the menu is not a failure. */
export async function shareFile(file: File): Promise<string | undefined> {
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) return 'No pudimos abrir el menú para compartir. Descarga el archivo.';
  }
}
