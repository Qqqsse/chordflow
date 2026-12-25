import { ChartLyricsRequestSchema } from '@chordflow/chart-schema';
import { readJsonBody } from '@/lib/api/body';
import { ok } from '@/lib/api/envelope';
import { ApiProblem, apiRoute } from '@/lib/api/handler';
import { requireAdmin } from '@/server/auth/guards';
import { requireId } from '@/server/catalog/lookups';
import { updateChartLyrics } from '@/server/lyrics/service';
import { assertSameOrigin, rateLimit } from '@/server/security';
import { readUploadConfig } from '@/server/uploads/config';

export const dynamic = 'force-dynamic';

/** Personal charts (ADR-007): finds, sets, shifts or removes lyrics as a new revision. */
export const PUT = apiRoute(
  async (request: Request, { params }: { params: Promise<{ id: string }> }, requestId) => {
    assertSameOrigin(request);
    const { db, userId } = await requireAdmin(request);
    const arrangementId = requireId((await params).id, 'ARRANGEMENT_NOT_FOUND');
    const parsed = ChartLyricsRequestSchema.safeParse(await readJsonBody(request, 512 * 1024));
    if (!parsed.success) {
      throw new ApiProblem(422, 'VALIDATION_FAILED', 'The lyrics request is invalid', {
        issues: parsed.error.issues.map((i) => ({ path: i.path.map(String), message: i.message })),
      });
    }
    if (parsed.data.action === 'find') rateLimit(request, `lyrics:${userId}`, 60, 60 * 60_000);
    const { urlImporter } = readUploadConfig(process.env);
    return ok(
      await updateChartLyrics(db, userId, urlImporter, arrangementId, parsed.data),
      requestId,
    );
  },
);
