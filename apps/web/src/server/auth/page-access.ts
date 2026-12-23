import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { readLocalOwnerHost } from './local-owner';
import { getSessionUser, type SessionUser } from './principal';

/*
 * Sign-in is hidden while one person uses the app on their own computer
 * (ADR-005). The accounts code stays; LOCAL_OWNER_MODE=false shows it again.
 */

/** Whether pages offer sign-in, sign-out and invitations. */
export function isSignInHidden(): boolean {
  return readLocalOwnerHost(process.env) !== null;
}

/** Leaves a page that only exists for accounts while sign-in is hidden. */
export function redirectIfSignInHidden(): void {
  // The configured address, because only that one is the owner's (127.0.0.1 is not localhost).
  if (isSignInHidden()) redirect(process.env.APP_BASE_URL ?? '/');
}

/** The signed-in user of a page that needs one. */
export async function requirePageUser(): Promise<SessionUser> {
  const user = await getSessionUser(await headers());
  if (user !== null) return user;
  redirectIfSignInHidden();
  redirect('/login');
}
