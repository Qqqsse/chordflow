import type { Metadata } from 'next';
import { LoginForm } from '@/components/account/login-form';
import { redirectIfSignInHidden } from '@/server/auth/page-access';

export const metadata: Metadata = { title: '登入' };
// Whether sign-in is offered is configuration of the running server, not of the build.
export const dynamic = 'force-dynamic';

export default function LoginPage() {
  redirectIfSignInHidden();
  return (
    <section aria-labelledby="login-title" className="space-y-4">
      <h1 id="login-title" className="text-2xl font-bold">
        登入
      </h1>
      <LoginForm />
    </section>
  );
}
