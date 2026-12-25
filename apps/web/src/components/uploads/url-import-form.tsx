'use client';

import type { AudioUpload } from '@chordflow/chart-schema';
import { useState, type SyntheticEvent } from 'react';
import { postJson } from '@/lib/api/client';
import { CURRENT_IMPORT_DECLARATION, IMPORT_DECLARATIONS } from '@/lib/rights-declaration';
import { importErrorMessage } from './labels';
import { useAudioDraft } from './use-audio-draft';

/**
 * Personal mode (ADR-004): paste one YouTube link and get its chord chart. The
 * audio is imported through the owner's private importer, analysed, and the
 * private chart opens by itself. Only rendered when the server says an importer
 * is configured for this administrator. Pressing the button is the declaration
 * shown next to it; its version is stored with the audio.
 */
export function UrlImportForm({
  onImported,
  initialUrl = '',
}: {
  onImported?: () => void;
  initialUrl?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const draft = useAudioDraft();

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const url = form.get('url');
    setBusy(true);
    setStatus('正在取得音訊，通常不到一分鐘，請不要關閉這個頁面…');
    const imported = await postJson<{ upload: AudioUpload }>('/api/v1/audio-imports', {
      url: typeof url === 'string' ? url : '',
      declarationVersion: CURRENT_IMPORT_DECLARATION,
      declarationAccepted: true,
    }).catch(() => null);
    if (imported?.data == null) {
      setBusy(false);
      setStatus(importErrorMessage(imported?.error?.code));
      return;
    }
    setStatus(null);
    onImported?.();
    await draft.run(imported.data.upload);
    setBusy(false);
  };

  return (
    <section aria-labelledby="import-form-title" className="space-y-3">
      <h2 id="import-form-title" className="text-lg font-semibold">
        貼上 YouTube 連結，產生和弦譜
      </h2>
      <p className="max-w-prose text-sm text-ink-muted">
        貼上單一影片的網址，完成後會自動打開譜。不支援播放清單、直播或需要登入的影片。
      </p>
      <form onSubmit={(e) => void submit(e)} className="space-y-4" aria-label="從連結匯入">
        <label className="block space-y-1 text-sm">
          <span>YouTube 影片網址</span>
          <input
            type="url"
            name="url"
            required
            maxLength={2048}
            defaultValue={initialUrl}
            placeholder="https://www.youtube.com/watch?v=…"
            className="min-h-11 w-full rounded-md border border-border bg-surface px-3"
          />
        </label>
        <button
          type="submit"
          disabled={busy || draft.working}
          className="min-h-11 rounded-md bg-ink px-4 text-sm font-medium text-surface disabled:opacity-50"
        >
          產生和弦譜
        </button>
        <p className="max-w-prose text-xs text-ink-muted">
          按下按鈕即表示：{IMPORT_DECLARATIONS[CURRENT_IMPORT_DECLARATION]}
        </p>
      </form>
      {(status ?? draft.status) !== null && (
        <p role="status" data-testid="import-status" className="font-medium">
          {status ?? draft.status}
        </p>
      )}
    </section>
  );
}
