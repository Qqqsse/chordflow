/*
 * Response security headers (SPEC §12). The Content-Security-Policy allows
 * only this origin for every resource type; the app embeds no third-party
 * scripts, fonts or images. The one foreign frame is YouTube's official player,
 * loaded when the reader presses play on a chart of theirs (ADR-004). Inline scripts/styles are allowed because
 * Next.js App Router inlines its hydration data and statically generated
 * pages cannot carry per-request nonces (see docs/security-and-rights.md,
 * ADR-002). `unsafe-eval` is added only for the development server.
 */

import { YOUTUBE_EMBED_ORIGIN } from './youtube-embed';

export function contentSecurityPolicy(options: { development: boolean }): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", "'unsafe-inline'", ...(options.development ? ["'unsafe-eval'"] : [])],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'"],
    'media-src': ["'self'"],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'frame-src': [YOUTUBE_EMBED_ORIGIN],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}

export function securityHeaders(options: { development: boolean }) {
  return [
    { key: 'Content-Security-Policy', value: contentSecurityPolicy(options) },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  ];
}
