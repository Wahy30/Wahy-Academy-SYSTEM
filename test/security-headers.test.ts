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
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    expect(res.headers.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');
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
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  expect(res.headers.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');
  const csp = res.headers.get('Content-Security-Policy');
  for (const directive of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) expect(csp).toContain(directive);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('applies headers without handler defaults and preserves non-API cache policy', async () => {
  const app = createApp(testRuntime());
  app.get('/api/fictional-plain', c => c.html('<p>Fictional</p>'));
  app.get('/api-fictional-plain', c => c.html('<p>Fictional</p>'));
  app.get('/fictional-public', c => { c.header('Cache-Control', 'public, max-age=60'); return c.html('<p>Fictional</p>'); });
  for (const [path, cache] of [['/api/fictional-plain', 'no-store'], ['/api-fictional-plain', null], ['/fictional-public', 'public, max-age=60']] as const) {
    const res = await app.fetch(new Request(ORIGIN + path), env);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(cache);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    expect(res.headers.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');
    for (const directive of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) expect(res.headers.get('Content-Security-Policy')).toContain(directive);
  }
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('applies headers to OPTIONS without adding a cross-origin preflight policy', async () => {
  const app = createApp(testRuntime());
  for (const [path, cache] of [['/api/health', 'no-store'], ['/fictional-missing', null]] as const) {
    const res = await app.fetch(new Request(ORIGIN + path, {method:'OPTIONS',headers:{Origin:'https://fictional.example.test','Access-Control-Request-Method':'GET'}}), env);
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe(cache);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    expect(res.headers.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');
    expect(res.headers.get('Content-Security-Policy')).toBeNull();
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  }
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('does not introduce HSTS for local HTTP and retains the new policies', async () => {
  const app = createApp(testRuntime());
  app.get('/fictional-http', c => c.html('<p>Fictional</p>'));
  const res = await app.fetch(new Request('http://localhost:8787/fictional-http'), env);
  expect(res.status).toBe(200);
  expect(res.headers.get('Strict-Transport-Security')).toBeNull();
  expect(res.headers.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');
  expect(res.headers.get('Content-Security-Policy')).toContain("form-action 'self'");
});
