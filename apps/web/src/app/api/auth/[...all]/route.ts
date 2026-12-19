import { fail, resolveRequestId } from '@/lib/api/envelope';
import { getAuth } from '@/server/auth';
import { getLocalOwner } from '@/server/auth/principal';

export const dynamic = 'force-dynamic';

/** better-auth endpoints (sign-in, sign-out, session). Unavailable in demo mode. */
async function handle(request: Request): Promise<Response> {
  const auth = getAuth();
  if (auth === null) {
    return fail(
      404,
      'NOT_FOUND',
      'Accounts are not available in demo mode',
      resolveRequestId(request.headers),
    );
  }
  if (request.method === 'GET' && new URL(request.url).pathname === '/api/auth/get-session') {
    const owner = await getLocalOwner(request.headers);
    if (owner !== null) {
      const { id, name, role } = owner;
      return Response.json(
        { user: { id, name, role }, localOwner: true },
        { headers: { 'cache-control': 'no-store' } },
      );
    }
  }
  return auth.handler(request);
}

export const GET = handle;
export const POST = handle;
