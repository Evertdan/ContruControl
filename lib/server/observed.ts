import { unstable_rethrow } from 'next/navigation';
import { log, withContext } from './log.ts';
import { reportError } from './monitor.ts';

/**
 * Wraps an API route: gives the request an id, records how it ended and turns an unexpected
 * error into the answer of the contract. `route` is the pattern, never the real address.
 */
export function observed<Rest extends unknown[]>(route: string, handler: (request: Request, ...rest: Rest) => Promise<Response> | Response) {
  return (request: Request, ...rest: Rest): Promise<Response> => {
    const request_id = crypto.randomUUID();
    return withContext({ request_id, route }, async () => {
      const started = performance.now();
      let response: Response | undefined;
      try {
        response = await handler(request, ...rest);
      } catch (error) {
        unstable_rethrow(error); // redirect() and notFound() are answers, not failures
        reportError(error);
        const message = 'Algo falló de nuestro lado. Inténtalo de nuevo.';
        response = Response.json({ error: { code: 'INTERNAL', message, request_id } }, { status: 500, headers: { 'cache-control': 'no-store' } });
      } finally {
        const duration_ms = Math.round(performance.now() - started);
        log((response?.status ?? 0) >= 500 ? 'error' : 'info', 'request', { method: request.method, status: response?.status, duration_ms });
      }
      const answer = new Response(response.body, response);
      answer.headers.set('x-request-id', request_id);
      return answer;
    });
  };
}
