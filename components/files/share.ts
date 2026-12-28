/** A file ready for the menu of the phone. Nothing if this phone cannot share it: then it is only downloaded. */
export async function fileToShare(address: string, name: string, type: string): Promise<File | undefined> {
  if (typeof navigator.share !== 'function') return undefined;
  try {
    const content = await fetch(address, { signal: AbortSignal.timeout(20_000) });
    const file = new File([await content.blob()], name, { type });
    return content.ok && navigator.canShare?.({ files: [file] }) ? file : undefined;
  } catch {
    return undefined;
  }
}

/** Opens the menu of the phone. Says what went wrong, if anything did: closing the menu is not a failure. */
export async function shareFile(file: File): Promise<string | undefined> {
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) return 'No pudimos abrir el menú para compartir. Descarga el archivo.';
  }
}
