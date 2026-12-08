// تصدير قايمة الفواتير من السيرفر (عيب QA 5 ديسمبر 2026): الزرار كان بيصدّر الصفحة الظاهرة بس (80 من 92).
// التصدير بيورّث شروط القايمة حرفيًا (نفس دالة list ونفس مفاتيح الفلتر)، وبيجيب كل المطابق من السيرفر
// على دفعات keyset بحد أقصى 50 ألف صف، والملف CSV بـBOM وتاريخ ISO في الاسم.
import type { RouteHandler } from '../../contracts/module';
import { financeReadCtx, noQuery } from './finance-auth';
import { list } from './service';
import { toCsv, type Cell } from '../../shared/export-format';
import { invalid } from './validation';
import { documentText, settlementText } from './settlement-labels';

const MAX_ROWS = 50000, PAGE = 100;
const NAME_STATE: Record<string, string> = { named: 'مسجل عند الإصدار', backfilled: 'مستعاد بعد الإصدار', erased: 'ممسوح (أسرة محذوفة)', unnamed: 'بدون اسم', restricted: 'محجوب' };
/** المبالغ أرقام في الملف (مش نصوص) عشان إكسل يجمعها؛ والفاضي «مش متاح» زي الشاشة. */
// الملف بيروح لمحاسب: كل مبلغ بكسرين، والعملة عمود لوحده (مش ملزوقة في نص المبلغ).
const amount = (minor: number | null | undefined): Cell => (Number.isSafeInteger(minor) ? ((minor as number) / 100).toFixed(2) : 'مش متاح');

// عيب 7 ديسمبر 2026 (قاسه المنسق على 938b2e1d): عمود «المسدد» طالع «مش متاح» في ٢٣٠ صف من ٢٣٠.
// السبب: التصدير كان بيقرا `cash` من صف القايمة، و`list` في service.ts بيفكّ `cash` و`allocated`
// وبيعرضهم باسمين تانيين — `paid_amount` (نقدي) و`settled` (المسدَّد الكلي). الحقل الصح هنا: `paid_amount`.
interface ExportRow { reference: string | null; due_date: string | null; invoice_date?: string | null; status: string; document?: string | null; settlement?: string | null; currency: string; total: number; paid_amount?: number | null; credit_note_amount?: number | null; credit_applied_amount?: number | null; remaining: number | null; family_name: string | null; family_name_state: string }

export const exportInvoicesRoute: RouteHandler = async (c) => {
  // بوابة التصدير (export.full، مالك ومدير) ثم سياق قراءة القايمة نفسه: list بيطلب billing.read حرفيًا.
  const read = await financeReadCtx(c, 'X');
  const ctx = { ...read, auth: { ...read.auth, permission: 'billing.read' as const } };
  const q = noQuery(c, ['status', 'family_id', 'reference', 'review', 'q', 'format', 'settlement', 'document']);
  const format = q.format?.[0] ?? 'csv';
  if (format !== 'csv') return invalid('invalid export format');
  // نفس مفاتيح الفلتر اللي القايمة بتقبلها — مفيش فلتر بيتحسب في المتصفح.
  const base: Record<string, string[]> = {};
  // شريحة حالة التسوية بتتفلتر في السيرفر، فالتصدير لازم يتبع نفس الشريحة اللي المستخدم شايفها.
  for (const k of ['status', 'family_id', 'reference', 'review', 'q', 'settlement', 'document']) { const v = q[k]; if (v) base[k] = v; }
  const probe = await list(ctx, 'invoices', { ...base, limit: ['1'], count: ['1'] });
  const total = probe.total ?? 0;
  if (total > MAX_ROWS) return invalid('الملف أكبر من 50 ألف صف؛ ضيّق الفلتر');
  // قرار المنسق 7 ديسمبر 2026: عمودين منفصلين — حالة المستند وحالة التسوية — بنفس نصوص القايمة.
  // قرار اللجنة 7 ديسمبر 2026: الملف يمشي على نفس قرار الجدول — «المسدد» كاش لوحده، والمخصوم عمودين
  // (إشعار دائن ورصيد مطبّق)، وتاريخ الفاتورة جنب قيمتها. الحقول دي أصلاً في صفوف القايمة، مفيش استعلام جديد.
  const header = ['الأسرة', 'رقم الفاتورة', 'قيمة الفاتورة', 'تاريخ الفاتورة', 'المسدد', 'مخصوم بإشعار دائن', 'رصيد مطبّق', 'العملة', 'الاستحقاق', 'حالة المستند', 'حالة التسوية', 'اسم الأسرة في الفاتورة', 'المتبقي'];
  const rows: Cell[][] = [];
  let cursor = '';
  for (;;) {
    const page = await list(ctx, 'invoices', { ...base, limit: [String(PAGE)], ...(cursor ? { cursor: [cursor] } : {}) }) as unknown as { rows: ExportRow[]; next_cursor: string | null };
    for (const r of page.rows) {
      rows.push([r.family_name ?? 'مش متاح', r.reference ?? 'مش متاح', amount(r.total), r.invoice_date ?? 'مش محدد', amount(r.paid_amount), amount(r.credit_note_amount), amount(r.credit_applied_amount), r.currency, r.due_date ?? 'مش محدد', documentText(r.document), settlementText(r.settlement), NAME_STATE[r.family_name_state] ?? 'مش معروف', amount(r.remaining)]);
    }
    if (!page.next_cursor || rows.length >= MAX_ROWS) break;
    cursor = page.next_cursor;
  }
  const filename = 'فواتير-' + new Date().toISOString().slice(0, 10) + '.csv';
  return new Response(toCsv(header, rows, { trailingNewline: false }), { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(filename),
    'Cache-Control': 'no-store',
  } });
};
