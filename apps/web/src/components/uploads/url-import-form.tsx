'use client';

import type { AudioUpload } from '@chordflow/chart-schema';
import { useState, type SyntheticEvent } from 'react';
import { postJson } from '@/lib/api/client';
import { CURRENT_IMPORT_DECLARATION, IMPORT_DECLARATIONS } from '@/lib/rights-declaration';
import { submitAudioDraft } from './audio-draft';
import { importErrorMessage } from './labels';

/**
 * Personal mode (ADR-004): paste one YouTube link, import its audio through the
 * owner's private importer and queue a private chord draft. Only rendered when
 * the server says an importer is configured for this administrator.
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
  const [jobId, setJobId] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const prefill = formKey === 0 ? initialUrl : '';

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const url = form.get('url');
    setBusy(true);
    setJobId(null);
    setStatus('匯入中：正在下載並轉換音訊，通常需要一兩分鐘，請不要關閉這個頁面…');
    const imported = await postJson<{ upload: AudioUpload }>('/api/v1/audio-imports', {
      url: typeof url === 'string' ? url : '',
      declarationVersion: CURRENT_IMPORT_DECLARATION,
      declarationAccepted: form.get('declarationAccepted') === 'on',
    }).catch(() => null);
    if (imported?.data == null) {
      setBusy(false);
      setStatus(importErrorMessage(imported?.error?.code));
      return;
    }
    const { upload } = imported.data;
    const job = await submitAudioDraft(upload).catch(() => null);
    setBusy(false);
    setFormKey((key) => key + 1);
    setJobId(job);
    setStatus(
      job === null
        ? `已匯入「${upload.title}」，但無法開始產生草稿；請在下方清單按「產生和弦草稿」再試一次。`
        : `已匯入「${upload.title}」，正在產生和弦草稿。`,
    );
    onImported?.();
  };

  return (
    <section aria-labelledby="import-form-title" className="space-y-3">
      <h2 id="import-form-title" className="text-lg font-semibold">
        貼上 YouTube 連結（個人模式）
      </h2>
      <p className="max-w-prose text-sm text-ink-muted">
        只接受單一影片，不接受播放清單、直播或需要登入的影片。音訊只保存在這台電腦，產生的譜只能是私人的。
      </p>
      <form
        key={formKey}
        onSubmit={(e) => void submit(e)}
        className="space-y-4"
        aria-label="從連結匯入"
      >
        <label className="block space-y-1 text-sm">
          <span>YouTube 影片網址</span>
          <input
            type="url"
            name="url"
            required
            maxLength={2048}
            defaultValue={prefill}
            placeholder="https://www.youtube.com/watch?v=…"
            className="min-h-11 w-full rounded-md border border-border bg-surface px-3"
          />
        </label>
        <label className="flex max-w-prose items-start gap-2 text-sm">
          <input type="checkbox" name="declarationAccepted" required className="mt-1" />
          <span>{IMPORT_DECLARATIONS[CURRENT_IMPORT_DECLARATION]}</span>
        </label>
        <button
          type="submit"
          disabled={busy}
          className="min-h-11 rounded-md bg-ink px-4 text-sm font-medium text-surface disabled:opacity-50"
        >
          匯入並產生和弦草稿
        </button>
      </form>
      {status !== null && (
        <p role="status" data-testid="import-status">
          {status}
          {jobId !== null && (
            <>
              {' '}
              <a className="underline" href={`/admin/jobs/${jobId}`}>
                查看草稿
              </a>
            </>
          )}
        </p>
      )}
    </section>
  );
}
