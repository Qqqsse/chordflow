import { RIGHTS_STATUSES, VISIBILITIES } from '@chordflow/chart-schema';
import { sql } from 'drizzle-orm';
import { beforeAll, expect, it } from 'vitest';
import { ANONYMOUS, canViewArrangement, isAdmin, type Principal } from '../access';
import { authUsers } from '../db/auth-schema';
import type { DatabaseHandle } from '../db/client';
import * as t from '../db/schema';
import { createPgCatalog } from './pg-repository';
import type { CatalogRepository } from './repository';
import { describeCatalogRepositoryContract } from './repository-contract';
import { normalizeSearchText } from './search-text';
import { searchCatalog } from './views';

/** Catalog integration suite; registered by `../db.integration.test.ts` against a seeded database. */
export function catalogIntegrationSuite(getHandle: () => DatabaseHandle): void {
  let handle: DatabaseHandle;
  let repo: CatalogRepository;

  beforeAll(() => {
    handle = getHandle();
    repo = createPgCatalog(handle.db);
  });

  describeCatalogRepositoryContract('postgres', () => repo);
  const expectDbError = async (work: Promise<unknown>, code: string) => {
    await expect(work).rejects.toSatisfy((error: unknown) => {
      const text = String((error as { cause?: unknown }).cause ?? error);
      return text.includes(code);
    });
  };

  it('search applies exactly the access rules, for every visibility, right and reader', async () => {
    const owner = 'usr_hidden_owner';
    const rows = VISIBILITIES.flatMap((visibility) =>
      RIGHTS_STATUSES.flatMap((lyrics) =>
        (['owner_original', 'unknown'] as const).map((chart) => ({ visibility, lyrics, chart })),
      ),
    ).map((row, n) => ({ ...row, id: `hidden_${String(n)}` }));
    await handle.db.insert(authUsers).values({
      id: owner,
      name: '可見性測試',
      email: 'hidden-owner@example.org',
    });
    await handle.db.insert(t.works).values(
      [...rows.map((r) => r.id), 'hidden_no_chart'].map((id) => ({
        id: `work_${id}`,
        title: `可見性測試 ${id}`,
        titleAliases: [],
        searchText: normalizeSearchText(`可見性測試 ${id}`),
      })),
    );
    await handle.db.insert(t.arrangements).values(
      rows.map((r) => ({
        id: `arr_${r.id}`,
        workId: `work_${r.id}`,
        name: '測試',
        variant: 'original',
        visibility: r.visibility,
        ownerUserId: owner,
        rightsLyrics: r.lyrics,
        rightsChart: r.chart,
      })),
    );
    const query = normalizeSearchText('可見性測試');
    const readers: Principal[] = [
      ANONYMOUS,
      { kind: 'user', userId: 'usr_someone_else', role: 'member' },
      { kind: 'user', userId: owner, role: 'member' },
      { kind: 'user', userId: 'usr_an_admin', role: 'admin' },
    ];
    for (const reader of readers) {
      const expected = rows
        .filter(({ visibility, lyrics, chart }) =>
          canViewArrangement(reader, {
            visibility,
            rights: { lyrics, chart, audio: 'unknown', attribution: null, notes: null },
            ownerUserId: owner,
          }),
        )
        .map((r) => `work_${r.id}`);
      // A work nobody has a visible chart for is only known to admins.
      if (isAdmin(reader)) expected.push('work_hidden_no_chart');
      const all = await repo.searchWorks(query, reader, { limit: 50, offset: 0 });
      expect(all.works.map((w) => w.id).sort()).toEqual(expected.sort());
      // Paging counts only what the reader may see.
      expect(all.hasMore).toBe(false);
      const exact = await repo.searchWorks(query, reader, { limit: expected.length, offset: 0 });
      expect(exact.hasMore).toBe(false);
    }
  });

  it('a source link does not reveal a hidden work', async () => {
    await handle.db.insert(t.sourceReferences).values({
      id: 'src_hidden_video',
      platform: 'youtube',
      platformSourceId: 'HIDDEN00001',
      metadata: { title: null, artist: null, durationMs: null },
      permission: 'discovery_only',
      permittedUses: [],
      acquiredAt: new Date().toISOString(),
    });
    await handle.db.insert(t.recordings).values({
      id: 'rec_hidden',
      workId: 'work_hidden_0',
      kind: 'unknown',
    });
    await handle.db
      .insert(t.recordingSources)
      .values({ recordingId: 'rec_hidden', sourceId: 'src_hidden_video' });
    const find = (reader: Principal) =>
      searchCatalog(repo, reader, 'https://youtu.be/HIDDEN00001', { limit: 5, cursor: null });
    expect(await find(ANONYMOUS)).toMatchObject({ source: { matchedSourceId: null }, items: [] });
    expect(await find({ kind: 'user', userId: 'usr_an_admin', role: 'admin' })).toMatchObject({
      source: { matchedSourceId: 'src_hidden_video' },
      items: [{ work: { id: 'work_hidden_0' } }],
    });
  });

  it('keeps revision documents immutable', async () => {
    const revision = await repo.getRevisionById('rev_demo_001');
    if (!revision) throw new Error('missing');
    await expectDbError(
      handle.db
        .update(t.chartRevisions)
        .set({ document: { ...revision.document, title: 'changed' } })
        .where(sql`${t.chartRevisions.id} = 'rev_demo_001'`),
      'CHART_REVISION_IMMUTABLE',
    );
    await expectDbError(
      handle.db.delete(t.chartRevisions).where(sql`${t.chartRevisions.id} = 'rev_demo_001'`),
      'CHART_REVISION_IMMUTABLE',
    );
  });

  it('rejects a published pointer to another arrangement or a draft', async () => {
    await expectDbError(
      handle.db
        .update(t.arrangements)
        .set({ publishedRevisionId: 'rev_demo_en_001' })
        .where(sql`${t.arrangements.id} = 'arr_demo_001'`),
      'PUBLISHED_REVISION_INVALID',
    );
  });

  it('rejects duplicate revision numbers and mismatched documents', async () => {
    const revision = await repo.getRevisionById('rev_demo_001');
    if (!revision) throw new Error('missing');
    const doc = { ...revision.document, chartRevisionId: 'rev_dup' };
    await expectDbError(
      handle.db.insert(t.chartRevisions).values({
        id: 'rev_dup',
        arrangementId: 'arr_demo_001',
        revision: 1,
        status: 'draft',
        origin: 'human',
        document: doc,
        schemaVersion: doc.schemaVersion,
      }),
      'chart_revisions_number',
    );
    await expectDbError(
      handle.db.insert(t.chartRevisions).values({
        id: 'rev_mismatch',
        arrangementId: 'arr_demo_001',
        revision: 2,
        status: 'draft',
        origin: 'human',
        document: doc,
        schemaVersion: doc.schemaVersion,
      }),
      'chart_revisions_document_ids',
    );
  });

  it('rejects cross-work mappings unless reviewed', async () => {
    await expectDbError(
      handle.db.insert(t.arrangementRecordings).values({
        arrangementId: 'arr_demo_en_001',
        recordingId: 'rec_demo_001',
        provenance: 'suggested',
      }),
      'CROSS_WORK_MAPPING',
    );
  });

  it('rejects timing for an unmapped recording', async () => {
    const sync = await repo.getRecordingSync('rec_demo_001', 'rev_demo_001');
    if (!sync) throw new Error('missing');
    await expectDbError(
      handle.db.insert(t.recordingSyncs).values({
        recordingId: 'rec_demo_en_001',
        chartRevisionId: 'rev_demo_001',
        document: { ...sync, recordingId: 'rec_demo_en_001' },
      }),
      'SYNC_WITHOUT_MAPPING',
    );
  });

  it('rejects a second source with the same platform id', async () => {
    await expectDbError(
      handle.db.insert(t.sourceReferences).values({
        id: 'src_dup',
        platform: 'youtube',
        platformSourceId: 'DEMO0000001',
        url: null,
        metadata: { title: null, artist: null, durationMs: null },
        permission: 'discovery_only',
        acquiredAt: '2026-10-24T00:00:00Z',
      }),
      'source_platform_id',
    );
  });
}
