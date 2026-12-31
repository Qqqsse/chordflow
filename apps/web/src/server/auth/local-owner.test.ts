import { describe, expect, it } from 'vitest';
import { isLocalOwnerRequest, readLocalOwnerHost } from './local-owner';

const local = { LOCAL_OWNER_MODE: 'true', APP_BASE_URL: 'http://localhost:3000' };

describe('local owner mode', () => {
  it('is off unless switched on', () => {
    expect(readLocalOwnerHost({ APP_BASE_URL: local.APP_BASE_URL })).toBeNull();
    expect(readLocalOwnerHost({ ...local, LOCAL_OWNER_MODE: 'false' })).toBeNull();
    expect(readLocalOwnerHost(local)).toBe('localhost:3000');
  });

  it.each([
    { ...local, LOCAL_OWNER_MODE: '1' },
    { ...local, APP_BASE_URL: 'https://chords.example.org' },
    { ...local, APP_BASE_URL: 'http://192.168.1.10:3000' },
    { ...local, APP_BASE_URL: 'http://localhost.example.org' },
    { ...local, APP_BASE_URL: undefined },
    { ...local, TRUST_PROXY: 'true' },
  ])('refuses to start when others could reach it: %o', (env) => {
    expect(() => readLocalOwnerHost(env)).toThrow('LOCAL_OWNER_MODE');
  });

  it.each<[string, Record<string, string>, boolean]>([
    ['this computer', { host: 'localhost:3000' }, true],
    ['Next.js forwarding', { host: 'localhost:3000', 'x-forwarded-host': 'localhost:3000' }, true],
    ['no host', {}, false],
    ['DNS rebinding', { host: 'evil.example:3000' }, false],
    ['a proxy', { host: 'localhost:3000', 'x-forwarded-host': 'me.tailnet.ts.net' }, false],
    [
      'a link from another site',
      { host: 'localhost:3000', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' },
      true,
    ],
    [
      'a sub-resource of another site',
      { host: 'localhost:3000', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' },
      false,
    ],
  ])('%s', (_name, headers, expected) => {
    expect(isLocalOwnerRequest(new Headers(headers), 'localhost:3000')).toBe(expected);
  });
});
