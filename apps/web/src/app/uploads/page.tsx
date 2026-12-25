import type { Metadata } from 'next';
import { AudioUploads } from '@/components/uploads/audio-uploads';
import { isSignInHidden, requirePageUser } from '@/server/auth/page-access';

export const metadata: Metadata = { title: '我的音訊' };
export const dynamic = 'force-dynamic';

export default async function UploadsPage() {
  await requirePageUser();
  return (
    <section aria-labelledby="uploads-title" className="space-y-4">
      <h1 id="uploads-title" className="text-2xl font-bold">
        我的音訊
      </h1>
      <p className="max-w-prose text-sm text-ink-muted">
        上傳自己錄製、或已取得授權的音訊，用來產生和弦草稿（目前只支援 WAV）。音訊只有你
        {isSignInHidden() ? '' : '和管理員'}看得到， 不會公開，也沒有任何網址可以直接下載。
      </p>
      <AudioUploads />
    </section>
  );
}
