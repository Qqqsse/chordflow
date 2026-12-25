import { fail, resolveRequestId } from '@/lib/api/envelope';
import { getAuth } from '@/server/auth';
import { isSignInHidden } from '@/server/auth/page-access';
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
    // Also said to requests that are not the owner's, so that no page offers sign-in.
    if (owner !== null || isSignInHidden()) {
      const user = owner === null ? null : { id: owner.id, name: owner.name, role: owner.role };
      return Response.json(
        { user, localOwner: true },
        { headers: { 'cache-control': 'no-store' } },
      );
    }
  }
  return auth.handler(request);
}

export const GET = handle;
export const POST = handle;
