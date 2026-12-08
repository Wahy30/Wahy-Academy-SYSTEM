// تصدير قايمة الفواتير من السيرفر (عيب QA 5 ديسمبر 2026): الزرار كان بيصدّر الصفحة الظاهرة (80 من 92).
// الاختبار بيثبت: نفس الفلاتر على السيرفر، كل المطابق مش الصفحة، BOM وتاريخ ISO في الاسم، وصلاحية تصدير لوحدها.
import { beforeAll, describe, expect, it } from 'vitest';
import { active, ctx, invoice, receipt } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';
import { createCard, frt, resetFamilies } from './support/families-harness';
import { call } from './support/harness';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment'); });

const raw = (q = '') => call(frt, 'GET', '/api/billing/invoices/export' + (q ? '?' + q : ''), { role: 'owner' });
const text = async (q = '') => { const r = await raw(q); expect(r.status, q).toBe(200); return await r.text(); };

describe('invoice list export', () => {
  it('refuses roles without the export permission', async () => {
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher', 'accountant'] as const) {
      expect((await call(frt, 'GET', '/api/billing/invoices/export', { role })).status, role).toBe(403);
    }
  });

  it('rejects an unknown format and unknown query fields', async () => {
    expect((await raw('format=xlsx')).status).toBe(400);
    expect((await raw('x=1')).status).toBe(400);
    expect((await raw('status=nope')).status).toBe(400);
  });

  it('exports every matching invoice as CSV with a BOM, an ISO date in the filename and money as numbers', async () => {
    await invoice((await createCard('+12025550931')).family.id);
    await invoice((await createCard('+12025550932')).family.id);
    const r = await raw();
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/csv');
    expect(decodeURIComponent(r.headers.get('content-disposition')!)).toMatch(/-\d{4}-\d{2}-\d{2}\.csv/);
    const bytes = new Uint8Array(await r.clone().arrayBuffer());
    expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xEF, 0xBB, 0xBF]); // BOM في البايتات (res.text() بيشيله)
    const body = await r.text();
    const lines = body.replace(/^\uFEFF/, '').trimEnd().split('\r\n');
    // قرار المنسق 7 ديسمبر 2026: عمودين منفصلين بدل عمود حالة واحد — حالة المستند وحالة التسوية،
    // بنفس تصنيف القايمة (ست حالات تسوية + ثلاث حالات مستند)، ومفيش قاموس تسميات تاني في ملف التصدير.
    // قرار 7 ديسمبر 2026: الأربعة اللي كانت في الجدول وناقصة من الملف (تاريخ الفاتورة · المسدد · مخصوم بإشعار دائن · رصيد مطبّق)
    // جنب «قيمة الفاتورة»، والـ٩ القديمة زي ما هي.
    expect(lines[0]).toBe('الأسرة,رقم الفاتورة,قيمة الفاتورة,تاريخ الفاتورة,المسدد,مخصوم بإشعار دائن,رصيد مطبّق,العملة,الاستحقاق,حالة المستند,حالة التسوية,اسم الأسرة في الفاتورة,المتبقي');
    expect(lines).toHaveLength(3);
    // المبلغ رقم مش نص (مش «856.00 ج.م») عشان إكسل يجمعه
    const cells = lines[1]!.split(',');
    const head = lines[0]!.split(','), col = (name: string) => head.indexOf(name);
    expect(col('المسدد')).toBeGreaterThan(-1);
    expect(cells[col('قيمة الفاتورة')]).toMatch(/^\d+\.\d{2}$/);
    expect(cells[col('العملة')]).toMatch(/^(USD|EGP)$/);
    expect(cells[col('تاريخ الفاتورة')]).toMatch(/^(\d{4}-\d{2}-\d{2}|مش محدد)$/);
    // عيب 7 ديسمبر 2026: «المسدد» كان بيطلع «مش متاح» في كل صف لأن التصدير كان بيقرا حقل `cash`
    // اللي `list` بيفكّه ويسميه `paid_amount` — الرقم لازم يكون رقم، مش بديل.
    expect(cells[col('المسدد')]).toMatch(/^-?\d+\.\d{2}$/);
    for (const k of ['مخصوم بإشعار دائن', 'رصيد مطبّق']) expect(cells[col(k)], k).toMatch(/^(-?\d+\.\d{2}|مش متاح)$/);
    expect(body.endsWith('\r\n')).toBe(false);
  });

  it('عمود «المسدد» بيقرا paid_amount من صف القايمة — دفعة ٤٠٠ تطلع ٤٠٠.٠٠ مش «مش متاح»', async () => {
    const f = (await createCard('+12025550941')).family.id;
    const { id } = await invoice(f);
    await record(ctx(), receipt(f, id, 400)); // المبالغ بالوحدة الصغرى (400 = 4.00)
    const body = (await text('family_id=' + f)).replace(/^\uFEFF/, '').trimEnd().split('\r\n');
    const head = body[0]!.split(','), cells = body[1]!.split(',');
    expect(cells[head.indexOf('المسدد')]).toBe('4.00');
    expect(cells[head.indexOf('المتبقي')]).toBe('6.00');
  });

  it('the filter is applied on the server: a status with no match exports the header only', async () => {
    const body = await text('status=void');
    expect(body.replace(/^\uFEFF/, '').trimEnd().split('\r\n')).toHaveLength(1);
  });
});
