import { AudioImportRequestSchema } from '@chordflow/chart-schema';
import { readJsonBody } from '@/lib/api/body';
import { ok } from '@/lib/api/envelope';
import { ApiProblem, apiRoute } from '@/lib/api/handler';
import { requireAdmin } from '@/server/auth/guards';
import { assertSameOrigin, rateLimit } from '@/server/security';
import { readUploadConfig } from '@/server/uploads/config';
import { importFromUrl } from '@/server/uploads/import';

export const dynamic = 'force-dynamic';

/** Personal mode (ADR-004): imports one video's audio through the owner's private importer. */
export const POST = apiRoute(async (request: Request, _context: unknown, requestId) => {
  assertSameOrigin(request);
  const user = await requireAdmin(request);
  rateLimit(request, `audio-imports:${user.userId}`, 20, 60 * 60_000);
  const parsed = AudioImportRequestSchema.safeParse(await readJsonBody(request, 8 * 1024));
  if (!parsed.success) {
    throw new ApiProblem(
      422,
      'VALIDATION_FAILED',
      'A video URL and the accepted personal-use declaration are required',
      {
        issues: parsed.error.issues.map((i) => ({ path: i.path.map(String), message: i.message })),
      },
    );
  }
  const upload = await importFromUrl(user.db, user, readUploadConfig(process.env), parsed.data);
  return ok({ upload }, requestId, 201);
});
