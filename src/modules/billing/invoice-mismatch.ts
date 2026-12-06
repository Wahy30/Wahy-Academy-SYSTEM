// Q51 (قرار المنسق 5 ديسمبر 2026، مبني على أدوات أودو المحاسبية): كشف عدم تطابق بين اتفاق الاشتراك
// وبين فاتورة قائمة غير مسددة. الكشف قراءة بحتة — مفيش أي حركة فلوس تلقائية، ومفيش تعديل أو إلغاء لفاتورة معتمدة.
// القاعدة: الفاتورة المرحّلة مستند؛ التصحيح بإشعار دائن/فاتورة جديدة، والإلغاء ممنوع لأنه بيمسح أثر التحصيل.
import type { Currency } from '../../contracts/types';

export interface InvoiceMismatch {
  subscription_id: string;
  invoice_id: string;
  invoice_reference: string | null;
  invoice_status: 'open' | 'partial';
  currency: Currency;
  /** المبلغ المتفق عليه في الاشتراك (snapshot وقت الحجز). */
  agreed_amount: number;
  /** الصافي المفوتر في سطر الفاتورة لنفس الاشتراك. */
  invoiced_amount: number;
}

const MISMATCH_SQL = `SELECT il.subscription_id AS subscription_id, i.id AS invoice_id, i.reference AS invoice_reference,
  i.status AS invoice_status, i.currency AS currency, s.agreed_amount AS agreed_amount,
  (il.amount - il.discount_amount) AS invoiced_amount
FROM invoice_lines il
JOIN invoices i ON i.id = il.invoice_id AND i.currency = il.currency
JOIN subscriptions s ON s.id = il.subscription_id
WHERE il.deleted_at IS NULL AND i.deleted_at IS NULL AND s.deleted_at IS NULL
  AND i.status IN ('open','partial') AND il.currency = s.currency
  AND (il.amount - il.discount_amount) <> s.agreed_amount`;

/** فواتير قائمة (غير مسددة أو مسددة جزئيًا) بمبلغ مختلف عن اتفاق اشتراكها — لاشتراك واحد أو لأسرة كاملة. */
export async function invoiceMismatches(db: D1Database, filter: { subscriptionId: string } | { familyId: string }): Promise<InvoiceMismatch[]> {
  const bySubscription = 'subscriptionId' in filter;
  const where = bySubscription ? 'il.subscription_id = ?1' : 's.family_id = ?1';
  const value = bySubscription ? filter.subscriptionId : filter.familyId;
  return (await db.prepare(`${MISMATCH_SQL} AND ${where} ORDER BY i.due_date, i.id`).bind(value).all<InvoiceMismatch>()).results;
}
