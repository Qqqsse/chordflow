import 'server-only';
import { ANONYMOUS, type Principal, type Role } from '../access';
import { getDatabase } from '../catalog';
import { getAuth } from '.';
import { ensureLocalOwner, isLocalOwnerRequest, readLocalOwnerHost } from './local-owner';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

/** The owner of a single-person installation (ADR-005); null when the mode is off or does not apply. */
export async function getLocalOwner(headers: Headers): Promise<SessionUser | null> {
  const handle = getDatabase();
  if (handle === null) return null;
  const host = readLocalOwnerHost(process.env);
  if (host === null || !isLocalOwnerRequest(headers, host)) return null;
  return ensureLocalOwner(handle.db);
}

/** Signed-in user for these request headers, or null (demo mode is always anonymous). */
export async function getSessionUser(headers: Headers): Promise<SessionUser | null> {
  const auth = getAuth();
  if (auth === null) return null;
  const owner = await getLocalOwner(headers);
  if (owner !== null) return owner;
  const session = await auth.api.getSession({ headers });
  if (session === null) return null;
  const role: unknown = (session.user as { role?: unknown }).role;
  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    role: role === 'admin' ? 'admin' : 'member',
  };
}

export async function getPrincipalFromHeaders(headers: Headers): Promise<Principal> {
  const user = await getSessionUser(headers);
  return user === null ? ANONYMOUS : { kind: 'user', userId: user.id, role: user.role };
}

export function getPrincipal(request: Request): Promise<Principal> {
  return getPrincipalFromHeaders(request.headers);
}
