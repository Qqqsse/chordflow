import 'server-only';
import { and, desc, eq, sql } from 'drizzle-orm';
import { getDatabase } from '../catalog';
import { arrangements, chartRevisions } from '../db/schema';
import type { SessionUser } from '../auth/principal';
import { readUploadConfig } from './config';
import { getUploadPolicy } from './service';

/** Whether this visitor can paste a link and have it imported (ADR-004). */
export async function canImportFromUrl(user: SessionUser | null): Promise<boolean> {
  const handle = getDatabase();
  if (handle === null || user === null) return false;
  const policy = await getUploadPolicy(
    handle.db,
    { userId: user.id, role: user.role },
    readUploadConfig(process.env),
  );
  return policy.urlImport !== null;
}

export interface PersonalSong {
  arrangementId: string;
  title: string;
  concertKey: string | null;
  /** The same video may have been imported more than once; the date tells the charts apart. */
  createdAt: string;
}

/** The songs this person imported, newest first. */
export async function listPersonalSongs(user: SessionUser): Promise<PersonalSong[]> {
  const handle = getDatabase();
  if (handle === null) return [];
  return handle.db
    .select({
      arrangementId: arrangements.id,
      title: sql<string>`${chartRevisions.document}->>'title'`,
      concertKey: sql<string | null>`${chartRevisions.document}->>'concertKey'`,
      createdAt: chartRevisions.createdAt,
    })
    .from(arrangements)
    .innerJoin(chartRevisions, eq(chartRevisions.id, arrangements.publishedRevisionId))
    .where(and(eq(arrangements.personalOnly, true), eq(chartRevisions.createdBy, user.id)))
    .orderBy(desc(chartRevisions.createdAt))
    .limit(30);
}
