// قرار المالك ٨ ديسمبر ٢٠٢٦: الحالات اللي الموظف بيقف فيها لها سبب دقيق بيقول السبب والخطوة اللي بعدها.
import { beforeEach, expect, it } from 'vitest';
import { REASON_TEXT } from '../src/shared/reason-text';
import { ulid } from '../src/shared/ulid';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);

const expectReason = (r: { status: number; json: any }, status: number, reason: keyof typeof REASON_TEXT) => {
  expect(r.status).toBe(status);
  expect(r.json).toMatchObject({ error: { reason, message: REASON_TEXT[reason] } });
};

it('طلب شكله مش معروف للنظام ← client_out_of_date', async () => {
  const r = await req('POST', '/auth/password-reset/request', 'owner', { email: 'fake@example.test', bogus: 1 });
  expectReason(r, 400, 'client_out_of_date');
});

it('ملاحظة على فاتورة مش موجودة ← invoice_missing_on_write', async () => {
  const r = await req('POST', '/billing/invoices/' + ulid() + '/notes', 'admin', { body: 'ملاحظة تجريبية' });
  expectReason(r, 404, 'invoice_missing_on_write');
});

it('اشتراك على طفل مش موجود ← booking_child_or_family_missing', async () => {
  const r = await req('POST', '/subscriptions', 'admin', { child_id: ulid(), package_id: 'pkg_m30_w2', currency: 'EGP' });
  expectReason(r, 404, 'booking_child_or_family_missing');
});

it('اشتراك على باقة مش موجودة ← booking_package_missing', async () => {
  const f = await createCard('+12125550198');
  const child = await req('POST', '/families/' + f.family.id + '/children', 'admin', { name: 'Fake Package Child' });
  expect(child.status).toBe(201);
  const r = await req('POST', '/subscriptions', 'admin', { child_id: child.json.children[0].id, package_id: 'pkg_not_there', currency: 'EGP' });
  expectReason(r, 404, 'booking_package_missing');
});

it('دليل رجوع الموافقة قصير ← opt_out_evidence_too_short', async () => {
  const f = await createCard('+12125550199');
  const card = () => req('GET', '/families/' + f.family.id, 'owner');
  const on = await req('POST', '/families/' + f.family.id + '/opt-out', 'owner', { opt_out: true, expected_updated_at: f.family.updated_at });
  expect(on.status).toBe(200);
  const after = await card();
  const r = await req('POST', '/families/' + f.family.id + '/opt-out', 'owner', { opt_out: false, evidence: 'قصير', expected_updated_at: after.json.family.updated_at });
  expectReason(r, 400, 'opt_out_evidence_too_short');
});
