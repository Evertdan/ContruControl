/** The address of the file, or 202 while it is being drawn: ask again after the seconds of Retry-After. */
export function pdfAnswer(url: string | undefined): Response {
  const headers = { 'cache-control': 'no-store' };
  if (url) return Response.json({ status: 'ready', url }, { headers });
  return Response.json({ status: 'pending' }, { status: 202, headers: { ...headers, 'retry-after': '2' } });
}
