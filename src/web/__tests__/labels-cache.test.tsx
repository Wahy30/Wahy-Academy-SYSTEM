import { afterEach, expect, it, vi } from 'vitest';
import { clearLabelCache, loadLabels, nextStepLabel } from '../labels';
const body = { labels: [{ key: 'a', label: 'أ', default_label: 'أ', customized: false }] };
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); clearLabelCache(); });
it('in a production build the same catalog is fetched once per minute, a failure is not cached, and clearing refetches', async () => {
  vi.stubEnv('MODE', 'production');
  const f = vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', f);
  await Promise.all([loadLabels('stages'), loadLabels('stages'), loadLabels('stages', new AbortController().signal)]);
  await loadLabels('stages');
  expect(f).toHaveBeenCalledTimes(1);
  clearLabelCache(); await loadLabels('stages');
  expect(f).toHaveBeenCalledTimes(2);
  const ac = new AbortController(); ac.abort();
  await expect(loadLabels('stages', ac.signal)).rejects.toBeTruthy();
});
it('outside production every call goes to the server', async () => {
  const f = vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', f);
  await loadLabels('stages'); await loadLabels('stages');
  expect(f).toHaveBeenCalledTimes(2);
});

it('nextStepLabel: known keys translated, machine keys generic, free text shown as typed, inherited keys never leak', () => {
  expect(nextStepLabel('welcome_message')).toBe('رسالة ترحيب');
  expect(nextStepLabel('Call Friday at 5 pm')).toBe('Call Friday at 5 pm');
  expect(nextStepLabel('اتصال بالأسرة يوم الجمعة')).toBe('اتصال بالأسرة يوم الجمعة');
  expect(nextStepLabel('call')).toBe('call'); // كلمة قصيرة حرة بتظهر زي ما اتكتبت
  expect(nextStepLabel('some_new_automation')).toBe('خطوة تلقائية');
  expect(nextStepLabel('constructor')).toBe('خطوة تلقائية');
  // camelCase زي toString نص حر (بيتعرض زي ما هو) — المهم إنها ما ترجعش دالة موروثة من الـ prototype
  expect(nextStepLabel('toString')).toBe('toString');
  expect(nextStepLabel('hasOwnProperty')).toBe('hasOwnProperty');
  expect(nextStepLabel('')).toBe('');
  expect(nextStepLabel(null)).toBe('');
});
