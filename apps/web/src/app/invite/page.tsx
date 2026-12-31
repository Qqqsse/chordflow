import type { Metadata } from 'next';
import { InviteForm } from '@/components/account/invite-form';
import { redirectIfSignInHidden } from '@/server/auth/page-access';

export const metadata: Metadata = { title: '接受邀請', referrer: 'no-referrer' };
// Whether sign-in is offered is configuration of the running server, not of the build.
export const dynamic = 'force-dynamic';

export default function InvitePage() {
  redirectIfSignInHidden();
  return (
    <section aria-labelledby="invite-title" className="space-y-4">
      <h1 id="invite-title" className="text-2xl font-bold">
        接受邀請
      </h1>
      <InviteForm />
    </section>
  );
}
