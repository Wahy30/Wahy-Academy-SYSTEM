import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { createApp } from '../src/worker/app';
import { fakeResolver, ORIGIN, testRuntime } from './support/harness';

it('sets security headers and no-store on API success, auth denial, missing routes and internal errors', async () => {
  const app = createApp(testRuntime(), { resolvePrincipal: fakeResolver });
  const failing = createApp(testRuntime(), { resolvePrincipal: async () => { throw new Error('fictional failure'); } });
  const cases = [
    [await app.fetch(new Request(ORIGIN + '/api/health'), env), 200],
    [await app.fetch(new Request(ORIGIN + '/api/auth/me'), env), 401],
    [await app.fetch(new Request(ORIGIN + '/api/users', { headers: { 'x-test-role': 'sales' } }), env), 403],
    [await app.fetch(new Request(ORIGIN + '/api/fictional-missing'), env), 404],
    [await failing.fetch(new Request(ORIGIN + '/api/health'), env), 500],
  ] as const;
  for (const [res, status] of cases) {
    expect(res.status).toBe(status);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('Content-Security-Policy')).toBeNull();
  }
});

it('sets CSP for HTML without dropping existing response headers', async () => {
  const app = createApp(testRuntime());
  app.get('/api/fictional-html', (c) => {
    c.header('Set-Cookie', 'fictional=1; Secure; HttpOnly');
    c.header('Cache-Control', 'public, max-age=60');
    return c.html('<p>Fictional</p>');
  });
  const res = await app.fetch(new Request(ORIGIN + '/api/fictional-html'), env);
  expect(res.status).toBe(200);
  expect(res.headers.get('Cache-Control')).toBe('no-store');
  expect(res.headers.get('Set-Cookie')).toContain('fictional=1');
  const csp = res.headers.get('Content-Security-Policy');
  for (const directive of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'"]) expect(csp).toContain(directive);
});
