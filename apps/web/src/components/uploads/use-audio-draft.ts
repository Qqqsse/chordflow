'use client';

import type { AudioUpload, GenerationJobView } from '@chordflow/chart-schema';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { JOB_ERROR_LABEL } from '@/components/jobs/labels';
import { getJson, putJson } from '@/lib/api/client';
import { draftOutcome, submitAudioDraft } from './audio-draft';

const POLL_MS = 1000;

/**
 * From stored audio to an open chart: queues the draft, reports progress and
 * opens the result. Imported songs are finished charts of the owner; other
 * uploads still open the review page.
 */
export function useAudioDraft() {
  const router = useRouter();
  const [status, setStatus] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const hasLeft = useCallback(() => !mounted.current, []);

  const run = useCallback(
    async (upload: AudioUpload, { canReview = true }: { canReview?: boolean } = {}) => {
      setWorking(true);
      setStatus('正在分析和弦…');
      const jobId = await submitAudioDraft(upload).catch(() => null);
      if (jobId === null) {
        setWorking(false);
        setStatus('無法開始分析，請到「我的音訊」再試一次。');
        return;
      }
      while (mounted.current) {
        const reply = await getJson<{ job: GenerationJobView }>(
          `/api/v1/generation-jobs/${jobId}`,
        ).catch(() => null);
        const outcome = reply?.data == null ? null : draftOutcome(reply.data.job);
        if (outcome?.kind === 'open' && reply?.data?.job.status === 'needs_review' && !canReview) {
          setWorking(false);
          setStatus('和弦草稿已完成，等管理員審查後就能看到。');
          return;
        }
        if (outcome?.kind === 'open') {
          const arrangementId = /^\/charts\/([^/?]+)$/.exec(outcome.href)?.[1];
          if (arrangementId !== undefined) {
            setStatus('和弦完成，正在找歌詞…');
            // Best effort: without lyrics the chart opens with a button to look for them.
            await putJson(`/api/v1/arrangements/${arrangementId}/lyrics`, { action: 'find' }).catch(
              () => null,
            );
            if (hasLeft()) return;
          }
          setStatus('完成，正在打開譜…');
          router.push(outcome.href);
          return;
        }
        if (outcome?.kind === 'failed') {
          setWorking(false);
          setStatus(
            outcome.code === null ? '分析已取消。' : `分析失敗：${JOB_ERROR_LABEL[outcome.code]}。`,
          );
          return;
        }
        if (outcome?.kind === 'no_worker') {
          setStatus('分析程式還沒啟動，啟動後會自動繼續，請不要關閉這個頁面…');
        } else if (outcome !== null) {
          setStatus('正在分析和弦…');
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
    },
    [router, hasLeft],
  );

  return { status, working, run };
}
