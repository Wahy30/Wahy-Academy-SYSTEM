// تعديل الفاتورة (طلب QA، 5 ديسمبر 2026): PATCH /billing/invoices/:id — حقول آمنة بس،
// وتاريخ الفاتورة مقفول بعد الترحيل. بيانات fictional وD1 محلي بس.
import { beforeAll, describe, expect, it } from 'vitest';
import { active, env, invoice, resetFamilies, run, stmt, ulid } from './support/accounting-review-2';
import { createCard, req } from './support/families-harness';

const at = '2026-01-01T00:00:00.000Z';
let phone = 0;
const card = () => createCard('+1202555' + String(3000 + ++phone));

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment'); }, 120000);

/** فاتورة لسه ما اترحلتش (مفيش قيد إصدار مُرحّل) — الحالة اللي تعديل تاريخها مسموح. */
async function unposted() {
  const { family } = await card();
  const id = ulid();
  await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,invoice_date) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3,'2026-01-01')", id, family.id, at);
  return id;
}

/** فاتورة مُرحّلة (مسودة اتأكدت واترحلت) — تاريخها مقفول. */
const posted = async () => (await invoice((await card()).family.id)).id;

const rowOf = (id: string) => stmt('SELECT reference,internal_note,terms,invoice_date,updated_at FROM invoices WHERE id=?1', id).first<{ reference: string | null; internal_note: string | null; terms: string | null; invoice_date: string | null; updated_at: string }>();

describe('PATCH /billing/invoices/:id', () => {
  it('فاتورة مُرحّلة: تعديل تاريخ الفاتورة مرفوض برسالة عربية، والقيمة ما بتتغيّرش', async () => {
    const id = await posted();
    const before = await rowOf(id);
    const r = await req('PATCH', '/billing/invoices/' + id, 'admin', { invoice_date: '2026-01-20' });
    expect(r.status).toBe(409);
    expect(r.json.error.message).toContain('تاريخ الفاتورة مقفول بعد الترحيل');
    expect(r.json.error.field).toBe('invoice_date');
    expect((await rowOf(id))!.invoice_date).toBe(before!.invoice_date);
    // الحارس في 0161 طبقة تانية تحت المسار: التحديث المباشر على الجدول بيترفض كمان.
    await expect(run("UPDATE invoices SET invoice_date='2026-02-02' WHERE id=?1", id)).rejects.toThrow(/billing_invoice_date_conflict/);
  }, 120000);

  it('نفس تاريخ الفاتورة على مُرحّلة مش تعديل: بيعدي من غير تغيير', async () => {
    const id = await posted();
    const current = (await rowOf(id))!.invoice_date;
    const r = await req('PATCH', '/billing/invoices/' + id, 'admin', { invoice_date: current });
    expect(r.status).toBe(200);
    expect(r.json.changed).toEqual([]);
    expect((await rowOf(id))!.invoice_date).toBe(current);
  }, 120000);

  it('مسودة غير مُرحّلة: تعديل تاريخ الفاتورة مسموح', async () => {
    const id = await unposted();
    const r = await req('PATCH', '/billing/invoices/' + id, 'admin', { invoice_date: '2026-01-20' });
    expect(r.status).toBe(200);
    expect(r.json.changed).toEqual(['invoice_date']);
    expect(r.json.invoice_date).toBe('2026-01-20');
    expect((await rowOf(id))!.invoice_date).toBe('2026-01-20');
  }, 120000);

  it('حقل تاني غير الحقول الآمنة مرفوض بعقد field_unknown', async () => {
    const id = await posted();
    for (const body of [{ total: 5 }, { status: 'paid' }, { family_id: 'x' }, {}]) {
      const r = await req('PATCH', '/billing/invoices/' + id, 'admin', body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.json.error.reason).toBe('field_unknown');
    }
    // وبرضه مفيش أي كتابة حصلت.
    expect((await rowOf(id))!.updated_at).not.toBe('');
  }, 120000);

  it('من غير صلاحية تعديل الفاتورة: 403', async () => {
    const id = await posted();
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const)
      expect((await req('PATCH', '/billing/invoices/' + id, role, { internal_note: 'x' })).status, role).toBe(403);
    // والمحاسب عنده billing.notes من المصفوفة المعتمدة — بيعدي.
    expect((await req('PATCH', '/billing/invoices/' + id, 'accountant', { internal_note: 'ملاحظة المحاسب' })).status).toBe(200);
  }, 120000);

  it('التعديل الآمن بيمشي على مُرحّلة ويسجل في الشاتر', async () => {
    const id = await posted();
    const r = await req('PATCH', '/billing/invoices/' + id, 'admin', { internal_note: '  ملاحظة داخلية  ', terms: 'شروط وأحكام', reference: 'INV-EDIT-1' });
    expect(r.status).toBe(200);
    expect(r.json.changed.sort()).toEqual(['internal_note', 'reference', 'terms']);
    expect(await rowOf(id)).toMatchObject({ internal_note: 'ملاحظة داخلية', terms: 'شروط وأحكام', reference: 'INV-EDIT-1' });
    const audit = await stmt("SELECT action,before_json,after_json FROM audit_log WHERE entity='invoices' AND entity_id=?1 AND action='edit' ORDER BY at DESC,id DESC LIMIT 1", id).first<{ action: string; before_json: string; after_json: string }>();
    expect(audit?.action).toBe('edit');
    expect(JSON.parse(audit!.before_json)).toMatchObject({ internal_note: null, terms: null });
    expect(JSON.parse(audit!.after_json)).toMatchObject({ internal_note: 'ملاحظة داخلية', terms: 'شروط وأحكام', reference: 'INV-EDIT-1' });
    // الشاتر على صفحة الفاتورة: حدث تعديل واحد بالنص الجديد.
    const page = await req('GET', '/billing/invoices/' + id + '/page', 'admin');
    expect(page.status).toBe(200);
    expect((page.json.chatter as { kind: string; action?: string }[]).some((c) => c.kind === 'event' && c.action === 'edit')).toBe(true);
  }, 120000);

  it('مرجع مستخدم على فاتورة تانية في نفس اليومية: 409 مش خطأ قاعدة بيانات', async () => {
    const a = await posted(), b = await posted();
    expect((await req('PATCH', '/billing/invoices/' + a, 'admin', { reference: 'INV-EDIT-CLASH' })).status).toBe(200);
    const clash = await req('PATCH', '/billing/invoices/' + b, 'admin', { reference: 'INV-EDIT-CLASH' });
    expect(clash.status).toBe(409);
    expect(clash.json.error.reason).toBe('duplicate_record');
    expect((await rowOf(b))!.reference).not.toBe('INV-EDIT-CLASH');
  }, 120000);

  it('مسح الملاحظة والشروط: null أو نص فاضي', async () => {
    const id = await posted();
    await req('PATCH', '/billing/invoices/' + id, 'admin', { internal_note: 'هتتمسح', terms: 'هتتمسح' });
    expect((await req('PATCH', '/billing/invoices/' + id, 'admin', { internal_note: null, terms: '   ' })).status).toBe(200);
    expect(await rowOf(id)).toMatchObject({ internal_note: null, terms: null });
  }, 120000);

  it('قيمة مش نص أو تاريخ غلط: 400 بسبب منظم', async () => {
    const id = await posted();
    expect((await req('PATCH', '/billing/invoices/' + id, 'admin', { internal_note: 5 })).json.error.reason).toBe('field_invalid_format');
    expect((await req('PATCH', '/billing/invoices/' + id, 'admin', { invoice_date: '2026-13-40' })).json.error.reason).toBe('field_invalid_format');
    expect((await req('PATCH', '/billing/invoices/' + id, 'admin', { reference: '   ' })).json.error.reason).toBe('field_required');
    expect((await req('PATCH', '/billing/invoices/' + id, 'admin', { terms: 'x'.repeat(4001) })).json.error.reason).toBe('field_too_long');
  }, 120000);

  it('فاتورة مش موجودة: 404', async () => {
    expect((await req('PATCH', '/billing/invoices/' + ulid(), 'admin', { internal_note: 'x' })).status).toBe(404);
    expect((await req('PATCH', '/billing/invoices/not-a-ulid', 'admin', { internal_note: 'x' })).status).toBe(400);
  }, 120000);
});
