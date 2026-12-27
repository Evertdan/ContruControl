import { NextResponse, type NextRequest } from 'next/server';
import { contentPolicy } from '@/lib/server/content-policy';

export function proxy(request: NextRequest) {
  const policy = contentPolicy(btoa(crypto.randomUUID()), process.env.NODE_ENV === 'development', process.env.STORAGE_ENDPOINT);
  // Next.js reads the nonce from the request and adds it to its own scripts.
  const headers = new Headers(request.headers);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}

export const config = { matcher: '/((?!_next/static|_next/image).*)' };
