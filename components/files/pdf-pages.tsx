'use client';
import { useEffect, useRef, useState } from 'react';
import type { PDFPageProxy } from 'unpdf/pdfjs';

/** About 16 MB of memory for each page that is drawn. */
const MAX_PIXELS = 4_000_000;

function draw(page: PDFPageProxy, canvas: HTMLCanvasElement, width: number, intent?: 'print') {
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(width / size.width, Math.sqrt(MAX_PIXELS / (size.width * size.height))) });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  return page.render({ canvas, viewport, ...(intent && { intent }) });
}

/** The pages of a PDF, nothing while it is read. The library arrives only when a preview opens. */
export function usePdfPages(content: Blob | undefined) {
  const [found, setFound] = useState<{ content: Blob; pages: PDFPageProxy[] | 'failed' }>();
  useEffect(() => {
    if (!content) return;
    let isCurrent = true;
    let release: (() => void) | undefined;
    const read = async () => {
      const { getResolvedPDFJS } = await import('unpdf');
      const { getDocument } = await getResolvedPDFJS();
      // Without WebAssembly: the policy of the site refuses it, and unpdf's own probe for it is reported too.
      const pdf = await getDocument({ data: new Uint8Array(await content.arrayBuffer()), useWasm: false, useSystemFonts: true }).promise;
      release = () => void pdf.loadingTask.destroy();
      if (!isCurrent) return release();
      const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, index) => pdf.getPage(index + 1)));
      if (isCurrent) setFound({ content, pages });
    };
    read().catch(() => { if (isCurrent) setFound({ content, pages: 'failed' }); });
    return () => { isCurrent = false; release?.(); };
  }, [content]);
  return found && found.content === content ? found.pages : undefined;
}

/** Drawn only while it is near the screen, so a long document does not fill the memory. */
export function PdfPage({ page, label, onFail }: { page: PDFPageProxy; label: string; onFail: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width, height } = page.getViewport({ scale: 1 });
  useEffect(() => {
    const canvas = ref.current!;
    let task: ReturnType<typeof draw> | undefined;
    const release = () => {
      task?.cancel();
      task = undefined;
      canvas.width = canvas.height = 0;
    };
    const observer = new IntersectionObserver((entries) => {
      if (!entries.at(-1)!.isIntersecting) return release();
      if (task) return;
      task = draw(page, canvas, canvas.clientWidth * window.devicePixelRatio);
      task.promise.catch((error: Error) => { if (error.name !== 'RenderingCancelledException') onFail(); });
    }, { root: canvas.parentElement, rootMargin: '100% 0px' });
    observer.observe(canvas);
    return () => { observer.disconnect(); release(); };
  }, [page, onFail]);
  return <canvas ref={ref} role="img" aria-label={label} style={{ aspectRatio: `${width} / ${height}` }} />;
}

/** Prints the document, not the screen: its pages are drawn apart, and only they reach the paper. */
export async function printPages(pages: PDFPageProxy[]) {
  const paper = document.createElement('div');
  paper.className = 'cc-print';
  for (const page of pages) {
    const canvas = paper.appendChild(document.createElement('canvas'));
    // 150 dots per inch: a PDF measures in 72.
    await draw(page, canvas, (page.getViewport({ scale: 1 }).width * 150) / 72, 'print').promise;
  }
  document.querySelector('body > .cc-print')?.remove();
  document.body.append(paper);
  window.addEventListener('afterprint', () => paper.remove(), { once: true });
  window.print();
}
