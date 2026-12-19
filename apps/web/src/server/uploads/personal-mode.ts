import 'server-only';
import { getDatabase } from '../catalog';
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
