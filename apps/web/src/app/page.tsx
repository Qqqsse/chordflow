import { headers } from 'next/headers';
import Link from 'next/link';
import { SearchForm } from '@/components/catalog/search-form';
import { UrlImportForm } from '@/components/uploads/url-import-form';
import { parseSourceUrl } from '@/server/source-url';
import { getSessionUser } from '@/server/auth/principal';
import { canImportFromUrl, listPersonalSongs } from '@/server/uploads/personal-mode';

export const dynamic = 'force-dynamic';

interface Props {
  searchParams: Promise<{ url?: string | string[] }>;
}

/** A link handed over by the search page: only a YouTube video, rebuilt from its id. */
function initialUrl(value: string | string[] | undefined): string {
  if (typeof value !== 'string') return '';
  const parsed = parseSourceUrl(value);
  return parsed.kind === 'source' && parsed.platform === 'youtube'
    ? `https://www.youtube.com/watch?v=${parsed.platformSourceId}`
    : '';
}

const SONG_DATE = new Intl.DateTimeFormat('zh-TW', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Taipei',
});

export default async function HomePage({ searchParams }: Props) {
  const { url } = await searchParams;
  const user = await getSessionUser(await headers());
  const canImport = await canImportFromUrl(user);
  const songs = canImport && user !== null ? await listPersonalSongs(user) : [];
  return (
    <section aria-labelledby="home-title" className="space-y-6">
      <h1 id="home-title" className="text-3xl font-bold tracking-tight">
        邊彈邊唱，譜就在眼前
      </h1>
      <p className="max-w-prose text-ink-muted">
        chordflow 是給吉他自彈自唱使用的和弦譜工具：移調、移調夾、級數顯示與指法圖，
        在手機、平板與電腦上都清楚易讀。
      </p>
      {canImport && <UrlImportForm initialUrl={initialUrl(url)} />}
      {songs.length > 0 && (
        <section aria-labelledby="songs-title" className="space-y-2">
          <h2 id="songs-title" className="text-lg font-semibold">
            我的歌
          </h2>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {songs.map((song) => (
              <li key={song.arrangementId}>
                <Link
                  href={`/charts/${song.arrangementId}`}
                  className="flex min-h-11 items-center justify-between gap-4 px-4 py-2 hover:underline"
                >
                  <span className="min-w-0 truncate">{song.title}</span>
                  <span className="shrink-0 text-sm text-ink-muted">
                    {song.concertKey !== null && `原調 ${song.concertKey}・`}
                    {SONG_DATE.format(new Date(song.createdAt))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {canImport && <h2 className="text-lg font-semibold">搜尋已有的譜</h2>}
      <SearchForm />
      {!canImport && (
        <p className="max-w-prose text-xs text-ink-muted">
          可以貼上 YouTube 或 Spotify 歌曲連結查詢曲庫，系統只辨識網址，不會下載或抓取內容。
        </p>
      )}
      <Link
        href="/demo"
        className="inline-flex min-h-11 items-center rounded-md bg-ink px-5 font-medium text-surface hover:opacity-90"
      >
        開啟示範譜
      </Link>
    </section>
  );
}
