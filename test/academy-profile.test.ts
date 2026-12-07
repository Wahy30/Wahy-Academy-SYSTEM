import { beforeEach, describe, expect, it } from 'vitest';
import { cleanProfile, EMPTY_PROFILE, patchProfile } from '../src/modules/core/academy-profile';
import { n, req, resetFamilies } from './support/families-harness';
beforeEach(resetFamilies);
const good = { name: 'أكاديمية', name_en: 'Academy', whatsapp: '+20 100 000 0000', email: 'a@b.co', website: 'example.com', address: 'القاهرة', payment_details: 'Bank X\nIBAN 1', invoice_notes: 'شكرًا' };
describe('academy profile settings', () => {
  it('validates fields: unknown keys, bad shapes, control chars and unsafe logo paths are rejected', () => {
    expect(cleanProfile(good)).not.toBeNull();
    expect(cleanProfile({ ...good, extra: 'x' })).toBeNull();
    expect(cleanProfile({ email: 'nope' })).toBeNull();
    expect(cleanProfile({ website: 'https://x.com' })).toBeNull();
    expect(cleanProfile({ whatsapp: 'call me' })).toBeNull();
    expect(cleanProfile({ logo_url: '//evil.com/x.png' })).toBeNull();
    expect(cleanProfile({ logo_url: '/a/../b.png' })).toBeNull();
    expect(cleanProfile({ name: 'a\u0000b' })).toBeNull();
    expect(cleanProfile({ name: 5 })).toBeNull();
    expect(cleanProfile({ email: '' })?.email).toBe('');
    expect(cleanProfile({})?.logo_url).toBe('/logo.png');
    expect(cleanProfile({})?.logo_has_name).toBe(true); expect(cleanProfile({ logo_has_name: false })?.logo_has_name).toBe(false); expect(cleanProfile({ logo_has_name: 'yes' })).toBeNull();
  });
  it('any signed-in role reads it; only the owner writes; the write is audited', async () => {
    expect((await req('GET', '/settings/academy', 'sales')).status).toBe(200);
    for (const role of ['admin', 'sales'] as const) expect((await req('PATCH', '/settings/academy', role, good)).status).toBe(403);
    expect((await req('PATCH', '/settings/academy', 'owner', { email: 'bad' })).status).toBe(400);
    const ok = await req('PATCH', '/settings/academy', 'owner', good);
    expect(ok.status).toBe(200);
    expect((await req('GET', '/settings/academy', 'sales')).json).toMatchObject(good);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='settings' AND entity_id='academy.profile'")).toBe(1);
  });
});

// عيب اتلقط في المختبر 7 ديسمبر: PATCH بحقل واحد كان بيرجع 200 وبيمسح الاسم والتواصل واللوجو (استبدال مش دمج).
it('PATCH is a partial merge: a missing field keeps its saved value, including the logo', async () => {
  expect((await req('PATCH', '/settings/academy', 'owner', good)).status).toBe(200);
  const logo = await req('PATCH', '/settings/academy', 'owner', { logo_url: '/api/assets/academy-logo/01M970ZQAAA0000000000000QA' });
  expect(logo.status).toBe(200);
  const one = await req('PATCH', '/settings/academy', 'owner', { invoice_notes: 'ملاحظة جديدة' });
  expect(one.status).toBe(200);
  expect(one.json).toMatchObject({ ...good, invoice_notes: 'ملاحظة جديدة', logo_url: '/api/assets/academy-logo/01M970ZQAAA0000000000000QA' });
  expect((await req('GET', '/settings/academy', 'sales')).json).toMatchObject({ ...good, invoice_notes: 'ملاحظة جديدة', logo_url: '/api/assets/academy-logo/01M970ZQAAA0000000000000QA' });
  // الحقل المبعوت فاضي بيتفرّغ فعلًا (الدمج مش تجاهل)
  const cleared = await req('PATCH', '/settings/academy', 'owner', { invoice_notes: '' });
  expect(cleared.json).toMatchObject({ name: good.name, invoice_notes: '' });
  // نفس الدمج على مستوى الدالة الصافية
  expect(patchProfile({ ...EMPTY_PROFILE, name: 'أكاديمية' }, { email: 'a@b.co' })).toMatchObject({ name: 'أكاديمية', email: 'a@b.co' });
});
