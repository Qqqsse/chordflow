import type { ChartLyricsData, ChartLyricsRequest } from '@chordflow/chart-schema';
import { putJson } from '@/lib/api/client';

const PROBLEMS: Readonly<Record<string, string>> = {
  LYRICS_NOT_FOUND: '找不到相符的歌詞。可以換個歌名或歌手再找，或自己貼上。',
  LYRICS_LOOKUP_FAILED: '歌詞資料庫暫時沒有回應，請稍後再試，或自己貼上。',
  LYRICS_NOT_SUPPORTED: '這份譜沒有時間資料，請到「我的音訊」重新產生後再加歌詞。',
  SERVICE_UNAVAILABLE: '匯入器沒有啟動，無法找歌詞；可以自己貼上。',
  REVISION_CONFLICT: '譜剛剛有其他修改，請重新整理頁面再試。',
  RATE_LIMITED: '查詢太頻繁，請稍後再試。',
};

export type LyricsReply = { ok: true; data: ChartLyricsData } | { ok: false; message: string };

export async function sendLyrics(
  arrangementId: string,
  request: ChartLyricsRequest,
): Promise<LyricsReply> {
  const reply = await putJson<ChartLyricsData>(
    `/api/v1/arrangements/${arrangementId}/lyrics`,
    request,
  ).catch(() => null);
  if (reply?.data != null) return { ok: true, data: reply.data };
  return {
    ok: false,
    message: PROBLEMS[reply?.error?.code ?? ''] ?? '歌詞沒有儲存成功，請再試一次。',
  };
}
