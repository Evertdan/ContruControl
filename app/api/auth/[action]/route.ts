import { recover, resendCode, resetPassword, secondStep, signIn, signOut, signUp, verifyEmail } from '@/core/access/application/accounts';
import { AppError } from '@/core/shared/errors';
import { observed } from '@/lib/server/observed';
import { addressOf } from '@/lib/server/rate-limit';
import { readJson } from '@/lib/server/read-json';

/** No form of the access is longer. Reading this little costs less than a count that would also stop who shares the address; the attempts have their own limit. */
const read = (request: Request) => readJson(request, 8 * 1024);

const pendingOf = (request: Request) => request.headers.get('cookie')?.match(/(?:^|; )cc_pending=([\w-]{36})(?:;|$)/)?.[1];
const pendingCookie = (id: string, seconds: number) => `cc_pending=${id}; Path=/api/auth; Max-Age=${seconds}; HttpOnly; SameSite=Strict${process.env.APP_URL!.startsWith('https:') ? '; Secure' : ''}`;

function answer(body: object, cookies = new Headers()): Response {
  const headers = new Headers({ 'cache-control': 'no-store' });
  for (const cookie of cookies.getSetCookie()) headers.append('set-cookie', cookie);
  return Response.json(body, { headers });
}
function waiting(id: string): Response {
  return answer({ next: 'verify' }, new Headers({ 'set-cookie': pendingCookie(id, 3600) }));
}

const actions: Record<string, (request: Request, address: string) => Promise<Response>> = {
  'sign-up': async (request, address) => waiting((await signUp(await read(request), address)).pending),
  'sign-in': async (request, address) => {
    const { cookies, ...entry } = await signIn(await read(request), request.headers, address);
    return answer(entry, cookies);
  },
  'second-step': async (request, address) => {
    const { rings, cookies } = await secondStep(await read(request), request.headers, address);
    return answer({ next: 'home', rings }, cookies);
  },
  verify: async (request, address) => {
    const { rings, cookies } = await verifyEmail(await read(request), pendingOf(request), request.headers, address);
    cookies.append('set-cookie', pendingCookie('', 0));
    return answer({ next: 'home', rings }, cookies);
  },
  resend: async (request, address) => {
    await resendCode(await read(request), pendingOf(request), address);
    return answer({ next: 'verify' });
  },
  recover: async (request, address) => {
    await recover(await read(request), address);
    return answer({ next: 'reset' });
  },
  reset: async (request, address) => {
    await resetPassword(await read(request), address);
    return answer({ next: 'sign-in' });
  },
  'sign-out': async (request) => answer({ next: 'sign-in' }, await signOut(request.headers)),
};

export const POST = observed('/api/auth/[action]', async (request, { params }: { params: Promise<{ action: string }> }) => {
  const { action } = await params;
  if (!Object.hasOwn(actions, action)) throw new AppError('NOT_FOUND', 'No encontramos esta página.');
  // Another site must not open or close a session in this browser.
  const origin = request.headers.get('origin');
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== (request.headers.get('host') ?? new URL(request.url).host)) throw new AppError('FORBIDDEN', 'Abre ContruControl desde su dirección para entrar.');
  return actions[action]!(request, addressOf(request));
});
