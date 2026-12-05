import { expect, it, vi } from 'vitest';
import { BOOKING_CONFLICTS } from '../client';
import { api, errorText, HttpError } from '../../../../web/api';

it('shows the real reason when a booking is rejected as outside the teacher availability', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'conflict', message: "schedule is outside the teacher's availability (in at least one DST period of the year)" } }), { status: 409 })));
  try { await api('POST', '/subscriptions', {}, undefined, BOOKING_CONFLICTS); expect.unreachable(); }
  catch (e) { expect(e).toBeInstanceOf(HttpError); expect(errorText(e)).toContain('إتاحة المدرس'); }
  vi.unstubAllGlobals();
});
it('keeps the generic text for an unlisted conflict message', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'conflict', message: 'something new' } }), { status: 409 })));
  try { await api('POST', '/subscriptions', {}, undefined, BOOKING_CONFLICTS); expect.unreachable(); }
  catch (e) { expect(errorText(e)).toContain('البيانات اتغيّرت'); }
  vi.unstubAllGlobals();
});
import { LESSON_CONFLICTS } from '../client';
it('maps known lesson reschedule conflicts to a specific Arabic reason', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'conflict', message: "outside the teacher's availability" } }), { status: 409 })));
  try { await api('POST', '/lessons/x/reschedule', {}, undefined, LESSON_CONFLICTS); expect.unreachable(); }
  catch (e) { expect(errorText(e)).toContain('إتاحة المدرس'); }
  expect(LESSON_CONFLICTS['teacher is busy in this period (trials, lessons)']).toContain('مشغول');
  vi.unstubAllGlobals();
});

it('maps a server reason code even when its message is not in the list', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'conflict', message: 'price missing for this package', reason: 'price_missing' } }), { status: 409 })));
  try { await api('POST', '/subscriptions', {}, undefined, BOOKING_CONFLICTS); expect.unreachable(); }
  catch (e) { expect(e).toBeInstanceOf(HttpError); expect((e as HttpError).safeConflictMessage).toContain('السعر'); expect(errorText(e)).toContain('الباقات والأسعار'); }
  vi.unstubAllGlobals();
});
it('maps the changed-since-loaded conflict by reason code so the form is not locked', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'conflict', message: 'subscription changed since you loaded it; reload', reason: 'record_changed' } }), { status: 409 })));
  try { await api('POST', '/subscriptions/x/change', {}, undefined, BOOKING_CONFLICTS); expect.unreachable(); }
  catch (e) { expect(e).toBeInstanceOf(HttpError); expect((e as HttpError).safeConflictMessage).toContain('حمّل الصفحة تاني'); }
  vi.unstubAllGlobals();
});
it('maps a message that carries a trailing parenthetical note to its listed reason', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'conflict', message: 'schedule overlaps another subscription of this child (in at least one DST period of the year)' } }), { status: 409 })));
  try { await api('POST', '/subscriptions', {}, undefined, BOOKING_CONFLICTS); expect.unreachable(); }
  catch (e) { expect(e).toBeInstanceOf(HttpError); expect(errorText(e)).toContain('اشتراك تاني للطفل'); }
  vi.unstubAllGlobals();
});
