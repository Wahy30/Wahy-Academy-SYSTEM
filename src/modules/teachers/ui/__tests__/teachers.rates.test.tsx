// 0209/م14 — أسعار ساعة المدرس (٩ ديسمبر ٢٠٢٦).
// القواعد اللي بيتحرس عليها: مين يقرا ومين يكتب · الصفر مقبول (الشاشة مش أضيق من السيرفر) ·
// السعر مش بيتعدّل ولا بيتحذف (مفيش PUT/PATCH/DELETE في المسار خالص) · الرد بيتقرا صارم.
import { describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me, Role } from '../../../../web/api';
import { canOpenPage } from '../../../../web/access';
import { ROUTE_TABLE } from '../../../../web/routes';
import { listRates, rateBody, rateFields, readRates, saveRate, writeRates, type Rate } from '../client';

const me = (role: Role): Me => ({ user: { id: 'fictional-user', name: 'موظف تجريبي', username: 'fictional', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) });
const sig = new AbortController().signal;
const rate = (patch: Partial<Rate> = {}): Rate => ({ id: 'fictional-rate', rate_per_hour: 12000, currency: 'EGP', effective_from: '2026-12-09', updated_at: '2026-12-09T12:00:00.000Z', ...patch });
const transport = (data: unknown, status = 200) => {
  const f = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(data), { status }));
  vi.stubGlobal('fetch', f);
  return f;
};
const bodyOf = (f: ReturnType<typeof transport>) => JSON.parse(String(f.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;

describe('م14 — الصلاحية بالمفتاح مش بالدور', () => {
  it('القراءة للمالك والإدارة والمحاسب، والكتابة للمالك والإدارة بس', () => {
    for (const r of ['owner', 'admin', 'accountant'] as const) expect(readRates(me(r))).toBe(true);
    for (const r of ['coordinator', 'sales', 'marketing', 'teacher'] as const) expect(readRates(me(r))).toBe(false);
    for (const r of ['owner', 'admin'] as const) expect(writeRates(me(r))).toBe(true);
    for (const r of ['accountant', 'coordinator', 'sales', 'marketing', 'teacher'] as const) expect(writeRates(me(r))).toBe(false);
  });
  it('الصفحة بتفتح على نفس المفتاح اللي بيحرس الـAPI: المحاسب بيفتح، المدرس لأ', () => {
    for (const r of ['owner', 'admin', 'accountant'] as const) expect(canOpenPage(me(r), 'teacherRates')).toBe(true);
    for (const r of ['coordinator', 'sales', 'marketing', 'teacher'] as const) expect(canOpenPage(me(r), 'teacherRates')).toBe(false);
    expect(ROUTE_TABLE.teacherRates?.[0]?.label).toBe('أسعار المدرسين');
  });
  it('بلا صلاحية قراءة مفيش أي نداء شبكة أصلاً', async () => {
    const f = transport({ rates: [] });
    await expect(listRates(me('coordinator'), 'fictional-teacher', sig)).rejects.toMatchObject({ status: 403 });
    await expect(saveRate(me('accountant'), 'fictional-teacher', { rate_per_hour: 100, currency: 'EGP', effective_from: '2026-12-09' }, sig)).rejects.toMatchObject({ status: 403 });
    expect(f).not.toHaveBeenCalled();
  });
});

describe('م14 — قواعد السعر', () => {
  it('المبلغ بيتحول لقروش، والصفر مقبول زي السيرفر', () => {
    expect(rateBody({ amount: '120', currency: 'EGP', effective_from: '2026-12-09' })).toEqual({ rate_per_hour: 12000, currency: 'EGP', effective_from: '2026-12-09' });
    expect(rateBody({ amount: '120.5', currency: 'USD', effective_from: '2026-12-09' })?.rate_per_hour).toBe(12050);
    expect(rateBody({ amount: '0', currency: 'EGP', effective_from: '2026-12-09' })?.rate_per_hour).toBe(0);
    expect(rateBody({ amount: '٠', currency: 'EGP', effective_from: '2026-12-09' })?.rate_per_hour).toBe(0);
    expect(rateBody({ amount: '0.00', currency: 'EGP', effective_from: '2026-12-09' })?.rate_per_hour).toBe(0);
  });
  it('بترفض الكسور التلاتة والفاصلة الغلط والعملة الغريبة والتاريخ الغلط', () => {
    for (const amount of ['120.555', '1,200', '', '  ', '-5', '١٢٣٤٥٦٧٨٩٠١٢٣٤٥٦٧٨']) expect(rateBody({ amount, currency: 'EGP', effective_from: '2026-12-09' })).toBeNull();
    expect(rateBody({ amount: '120', currency: 'SAR', effective_from: '2026-12-09' })).toBeNull();
    expect(rateBody({ amount: '120', currency: 'EGP', effective_from: '09/12/2026' })).toBeNull();
  });
  it('حقول الفورم: المبلغ والتاريخ، والتاريخ مايبدأش قبل النهارده', () => {
    const fields = rateFields('2026-12-09');
    expect(fields.map(f => f.name)).toEqual(['amount', 'effective_from']);
    expect(fields[0]!.rule?.('120', { amount: '120', currency: 'EGP', effective_from: '2026-12-09' })).toBeNull();
    expect(fields[0]!.rule?.('0', { amount: '0', currency: 'EGP', effective_from: '2026-12-09' })).toBeNull();
    expect(fields[0]!.rule?.('abc', { amount: 'abc', currency: 'EGP', effective_from: '2026-12-09' })).toBe('rateAmount');
    expect(fields[1]!.rule?.('2026-12-08', { amount: '120', currency: 'EGP', effective_from: '2026-12-08' })).toBe('dateTooEarly');
    expect(fields[1]!.rule?.('2026-12-09', { amount: '120', currency: 'EGP', effective_from: '2026-12-09' })).toBeNull();
  });
});

describe('م14 — القراءة الصارمة والحفظ', () => {
  it('القايمة بتتقرا وبتترتب من الأحدث، والصف الغلط بيفشّل القراءة', async () => {
    transport({ rates: [rate({ id: 'fictional-old', effective_from: '2026-01-01' }), rate({ id: 'fictional-new', effective_from: '2026-12-01' })] });
    expect((await listRates(me('owner'), 'fictional-teacher', sig)).map(r => r.id)).toEqual(['fictional-new', 'fictional-old']);
    for (const bad of [rate({ rate_per_hour: -1 }), rate({ rate_per_hour: 120.5 }), rate({ currency: 'SAR' }), rate({ effective_from: 'bad' }), rate({ updated_at: 'bad' })]) {
      transport({ rates: [bad] });
      await expect(listRates(me('owner'), 'fictional-teacher', sig)).rejects.toMatchObject({ status: 500 });
    }
    transport({ rates: [rate(), rate()] });
    await expect(listRates(me('owner'), 'fictional-teacher', sig)).rejects.toMatchObject({ status: 500 });
  });
  it('الحفظ POST بس، وبيبعت المبلغ بالقرش، وبيرفض رد مش فيه السعر اللي طلبناه', async () => {
    const f = transport({ rates: [rate({ rate_per_hour: 15000, effective_from: '2026-12-10' })] });
    await saveRate(me('owner'), 'fictional-teacher', { rate_per_hour: 15000, currency: 'EGP', effective_from: '2026-12-10' }, sig);
    expect(f.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(String(f.mock.calls[0]?.[0])).toMatch(/\/teachers\/fictional-teacher\/rates$/);
    expect(bodyOf(f)).toEqual({ rate_per_hour: 15000, currency: 'EGP', effective_from: '2026-12-10' });
    transport({ rates: [rate()] });
    await expect(saveRate(me('owner'), 'fictional-teacher', { rate_per_hour: 15000, currency: 'EGP', effective_from: '2026-12-10' }, sig)).rejects.toMatchObject({ status: 500 });
  });
  it('مفيش طريق من العميل يعدّل أو يحذف سعر — التصدير مافيهوش غير قراءة وحفظ', async () => {
    const client = await import('../client');
    for (const name of Object.keys(client)) expect(name).not.toMatch(/^(update|edit|delete|remove)Rate/);
  });
});
