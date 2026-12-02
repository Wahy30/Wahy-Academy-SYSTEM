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
  catch (e) { expect(errorText(e)).toContain('البيانات اتغيرت'); }
  vi.unstubAllGlobals();
});
