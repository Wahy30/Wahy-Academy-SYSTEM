// مراجعة PR #2 نقطة ٧أ: الطلبات المرفوضة بتتسجل structured log في الـ Worker (مش D1)، من غير بيانات شخصية.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, count, resetTables, testRuntime } from './support/harness';

const rt = testRuntime();

type Log = Record<string, unknown>;
function rejectedLogs(spy: { mock: { calls: unknown[][] } }): Log[] {
  return spy.mock.calls
    .map((args: unknown[]): Log | null => {
      try {
        return JSON.parse(String(args[0]));
      } catch {
        return null;
      }
    })
    .filter((x: Log | null): x is Log => x?.type === 'request_rejected');
}

describe('مراجعة ٧أ — log للطلبات المرفوضة', () => {
  let spy: { mock: { calls: unknown[][] }; mockRestore(): void };
  beforeEach(async () => {
    await resetTables();
    spy = vi.spyOn(console, 'warn').mockImplementation(() => {}) as unknown as typeof spy;
  });
  afterEach(() => spy.mockRestore());

  it('401 و403 وCSRF: method + path من غير query + السبب + request_id بس', async () => {
    await call(rt, 'GET', '/api/demo/items?phone=%2B12125550100&email=p%40example.test');
    await call(rt, 'GET', '/api/demo/items', { role: 'teacher' });
    await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'Test Parent' }, origin: 'https://evil.example' });
    const logs = rejectedLogs(spy);
    expect(logs.map((l) => l.reason)).toEqual(['unauthorized', 'forbidden', 'csrf']);
    for (const l of logs) {
      expect(Object.keys(l).sort()).toEqual(['method', 'path', 'reason', 'request_id', 'type']);
      expect(l.path).toBe('/api/demo/items');
      expect(typeof l.request_id).toBe('string');
      expect(JSON.stringify(l)).not.toMatch(/phone|email|5550100|example\.test|Test Parent|u_teacher|u_sales/);
    }
    expect(logs[0]!.method).toBe('GET');
    expect(logs[2]!.method).toBe('POST');
  });

  it('مبيكتبش في D1', async () => {
    const before = await count('SELECT COUNT(*) AS n FROM audit_log');
    for (let i = 0; i < 5; i++) await call(rt, 'GET', '/api/demo/items');
    expect(await count('SELECT COUNT(*) AS n FROM audit_log')).toBe(before);
    expect(rejectedLogs(spy)).toHaveLength(5);
  });

  it('الطلبات الناجحة مبتطلعش log رفض', async () => {
    await call(rt, 'GET', '/api/demo/items', { role: 'admin' });
    expect(rejectedLogs(spy)).toHaveLength(0);
  });
});
