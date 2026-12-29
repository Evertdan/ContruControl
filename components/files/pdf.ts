const failed = 'No pudimos preparar el PDF. Intenta de nuevo en unos minutos.';

/** Asks until the server has the PDF. Gives its address, which works for 5 minutes, or what went wrong. */
export async function askPdf(address: string, gone: string, /** What is asked for, as JSON, when the address alone does not say it. */ ask?: string): Promise<{ url: string } | { problem: string }> {
  try {
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const answer = await fetch(address, { ...(ask && { method: 'POST', headers: { 'content-type': 'application/json' }, body: ask }), signal: AbortSignal.timeout(15_000) });
      if (answer.status === 200) return { url: (await answer.json()).url };
      if (answer.status === 404) return { problem: gone };
      if (answer.status === 429) return { problem: 'Hubo muchos intentos desde tu conexión. Espera unos minutos.' };
      if (answer.status !== 202) return { problem: failed };
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
    return { problem: failed };
  } catch {
    return { problem: navigator.onLine ? failed : 'Conéctate a internet para descargar el PDF.' };
  }
}

/** The browser downloads the file and the page stays. Says what went wrong, if anything did. */
export async function openPdf(address: string, gone: string): Promise<string | undefined> {
  const answer = await askPdf(address, gone);
  if ('problem' in answer) return answer.problem;
  window.location.assign(answer.url);
}
