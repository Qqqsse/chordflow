import { and, asc, eq, notExists, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { authAccounts, authUsers } from '../db/auth-schema';

/*
 * Local owner mode (ADR-005, docs/security-and-rights.md): a single-person
 * installation that only this computer can open needs no sign-in, so requests
 * to the loopback address act as the owner (administrator). Off by default.
 *
 * Anything that can reach the port is the administrator, so the mode refuses
 * to start unless APP_BASE_URL is a loopback address, and each request must be
 * addressed to exactly that host: another site that points its own name at
 * 127.0.0.1 (DNS rebinding) stays anonymous. Writes keep their Origin check.
 */

export const LOCAL_OWNER_ID = 'local-owner';
const LOCAL_OWNER_EMAIL = 'local-owner@localhost.invalid';
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The host requests must be addressed to, or null when the mode is off. */
export function readLocalOwnerHost(
  env: Readonly<Record<string, string | undefined>>,
): string | null {
  const value = env.LOCAL_OWNER_MODE?.trim() ?? '';
  if (value === '' || value === 'false') return null;
  if (value !== 'true') throw new Error('LOCAL_OWNER_MODE must be true or false');
  const base = env.APP_BASE_URL ?? '';
  if (!URL.canParse(base) || !LOOPBACK.has(new URL(base).hostname)) {
    throw new Error('LOCAL_OWNER_MODE requires APP_BASE_URL to be a loopback address');
  }
  if (env.TRUST_PROXY === 'true') {
    throw new Error('LOCAL_OWNER_MODE cannot be combined with TRUST_PROXY');
  }
  return new URL(base).host;
}

export function isLocalOwnerRequest(headers: Headers, host: string): boolean {
  if (headers.get('host') !== host) return false;
  // Next.js fills this in from Host; a proxy in front would put its public name here.
  const forwarded = headers.get('x-forwarded-host');
  if (forwarded !== null && forwarded !== host) return false;
  // Other sites may link here, but not load private data as a sub-resource.
  return (
    headers.get('sec-fetch-site') !== 'cross-site' || headers.get('sec-fetch-mode') === 'navigate'
  );
}

/** The first administrator, created without a password when the installation has none. */
export async function ensureLocalOwner(db: Database) {
  const find = () =>
    db
      .select({ id: authUsers.id, name: authUsers.name, email: authUsers.email })
      .from(authUsers)
      .where(eq(authUsers.role, 'admin'))
      .orderBy(asc(authUsers.createdAt), asc(authUsers.id))
      .limit(1);
  let [owner] = await find();
  if (owner === undefined) {
    await db
      .insert(authUsers)
      .values({ id: LOCAL_OWNER_ID, name: '我', email: LOCAL_OWNER_EMAIL, role: 'admin' })
      .onConflictDoNothing();
    [owner] = await find();
  }
  if (owner === undefined) throw new Error('the local owner could not be created');
  return { ...owner, role: 'admin' as const };
}

/** True when the only thing missing for the local owner to sign in is a password. */
export async function localOwnerNeedsPassword(db: Database): Promise<boolean> {
  const rows = await db
    .select({ one: sql<number>`1` })
    .from(authUsers)
    .where(
      and(
        eq(authUsers.id, LOCAL_OWNER_ID),
        notExists(
          db
            .select({ one: sql<number>`1` })
            .from(authAccounts)
            .where(eq(authAccounts.userId, authUsers.id)),
        ),
      ),
    );
  return rows.length > 0;
}
