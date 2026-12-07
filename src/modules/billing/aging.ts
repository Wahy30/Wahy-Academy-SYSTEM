// أعمار الديون (بند م20): تقرير قراءة بحت على الفواتير غير المسددة، مجمّع لكل أسرة في شرائح تأخير عن تاريخ الاستحقاق.
// مفيش أي كتابة ولا حساب جديد للمبالغ: الباقي على الفاتورة = الإجمالي − المسدد/الإشعارات/الرصيد المطبّق بنفس تعبير الدفاتر.
import type { Ctx } from './service';
import { CURRENCIES, type Currency } from '../../contracts/types';
import { cairoToday } from '../../shared/time';
import { familyNames } from '../families/queries';
import { ledgerReadAuth } from './ledger-common';
import { INVOICE_ALLOCATED_SQL, LIVE_FAMILY_SQL } from './queries';
import { conflict, invalid } from './validation';
import { date } from './ledger-common';

/** الشرائح ثابتة ومعلنة للواجهة: غير مستحقة، 0–30، 31–60، 61–90، وأكثر من 90 يومًا. */
export const AGING_BUCKETS = ['not_due', '0_30', '31_60', '61_90', 'over_90'] as const;
export type AgingBucket = typeof AGING_BUCKETS[number];
export interface AgingRow { family_id: string; family_name: string | null; amounts: Record<AgingBucket, number>; total: number; invoices: number }
export interface AgingReport {
  currency: Currency; as_of: string; period_start: string | null; period_end: string | null;
  buckets: readonly AgingBucket[]; rows: AgingRow[]; totals: Record<AgingBucket, number> & { total: number };
  invoice_count: number; truncated: boolean;
}
const ok = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
// الأيام من تاريخ الاستحقاق (أو تاريخ الفاتورة لو مفيش استحقاق)، وسالبة معناها إن الميعاد لسه مجاش.
const DAYS_SQL = "CAST(julianday(?2)-julianday(COALESCE(i.due_date,i.invoice_date)) AS INTEGER)";
/**
 * GET /billing/aging — قراءة للمالك والمحاسب (قرار الأغلبية 5 ديسمبر).
 * as_of افتراضيًا النهاردة بتوقيت القاهرة؛ الفلترة على تاريخ الترحيل (posting_date) زي باقي شاشات الدفاتر.
 * الفاتورة اللي ميعاد استحقاقها لسه مجاش ليها شريحة مستقلة «غير مستحقة» قبل 0–30: دي مش دين متأخر،
 * ودمجها في 0–30 بيشوّه مؤشرات التحصيل (قرار الأغلبية 3/3، 6 ديسمبر 2026).
 * الباقي على الفاتورة بيتخصم منه الرصيد المطبّق فعلًا بس (دفعات + إشعارات دائنة مؤكدة + استخدام رصيد) — نفس تعبير الدفاتر.
 */
export async function readAgingReport(ctx: Ctx, input: unknown): Promise<AgingReport> {
  await ledgerReadAuth(ctx);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid('invalid aging fields', 'field_required');
  const v = input as Record<string, unknown>;
  const unknown = Object.keys(v).find((k) => !['currency', 'as_of', 'period_start', 'period_end'].includes(k));
  if (unknown) return invalid('invalid aging fields', 'field_unknown');
  if (typeof v.currency !== 'string' || !(CURRENCIES as readonly string[]).includes(v.currency)) return invalid('explicit supported currency required', 'field_invalid_format', 'currency');
  const as_of = v.as_of === null || v.as_of === undefined ? cairoToday(ctx.now) : date(v.as_of);
  const start = v.period_start === null || v.period_start === undefined ? null : date(v.period_start);
  const end = v.period_end === null || v.period_end === undefined ? null : date(v.period_end);
  if (start !== null && end !== null && start > end) return invalid('بداية الفترة بعد نهايتها. صحّح التاريخين وجرّب تاني.', 'field_invalid_format', 'period_start');
  const currency = v.currency as Currency;
  const { results } = await ctx.db.prepare(`SELECT family_id,
      SUM(CASE WHEN days<0 THEN bal ELSE 0 END) AS bnd,
      SUM(CASE WHEN days>=0 AND days<=30 THEN bal ELSE 0 END) AS b0,
      SUM(CASE WHEN days>30 AND days<=60 THEN bal ELSE 0 END) AS b1,
      SUM(CASE WHEN days>60 AND days<=90 THEN bal ELSE 0 END) AS b2,
      SUM(CASE WHEN days>90 THEN bal ELSE 0 END) AS b3,
      COUNT(*) AS invoices
    FROM (SELECT i.family_id AS family_id,i.total-${INVOICE_ALLOCATED_SQL} AS bal,${DAYS_SQL} AS days
      FROM invoices i
      WHERE i.currency=?1 AND i.deleted_at IS NULL AND i.status IN ('open','partial')
        AND i.total-${INVOICE_ALLOCATED_SQL}>0
        AND EXISTS (${LIVE_FAMILY_SQL.replace('?1', 'i.family_id')})
        AND EXISTS (SELECT 1 FROM journal_entries j WHERE j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted'
          -- عيب QA 7 ديسمبر 2026: as_of كان بيستخدم في حساب الأيام بس، مش في اختيار الفواتير — ففاتورة
          -- اترحّلت 7 ديسمبر كانت بتظهر في تقرير 1 نوفمبر والإجمالي مبيتحركش. التقرير بقى لحد as_of فعلًا.
          AND j.posting_date<=?2 AND (?3 IS NULL OR j.posting_date>=?3) AND (?4 IS NULL OR j.posting_date<=?4)))
    GROUP BY family_id ORDER BY family_id LIMIT 501`).bind(currency, as_of, start, end).all<{ family_id: string; bnd: number; b0: number; b1: number; b2: number; b3: number; invoices: number }>();
  // Never publish a partial financial total as a complete report.
  if (results.length > 500) return conflict('التقرير فيه أكتر من 500 أسرة، فالإجمالي غير متاح. ضيّق فترة الترحيل واعرض التقرير تاني.');
  const names = await familyNames(ctx.db, results.map((r) => r.family_id));
  const totals = { not_due: 0, '0_30': 0, '31_60': 0, '61_90': 0, over_90: 0 } as Record<AgingBucket, number>;
  let invoice_count = 0;
  const rows: AgingRow[] = results.map((r) => {
    // أي رقم مش عدد صحيح آمن ← التقرير «غير متاح» بدل مجموع غلط.
    const amounts = { not_due: r.bnd, '0_30': r.b0, '31_60': r.b1, '61_90': r.b2, over_90: r.b3 } as Record<AgingBucket, number>;
    for (const b of AGING_BUCKETS) if (!ok(amounts[b])) return invalid('aging totals exceed safe integer', 'field_invalid_format');
    const total = AGING_BUCKETS.reduce((sum, b) => sum + amounts[b], 0);
    if (!ok(total) || !ok(r.invoices)) return invalid('aging totals exceed safe integer', 'field_invalid_format');
    for (const b of AGING_BUCKETS) totals[b] += amounts[b];
    invoice_count += r.invoices;
    return { family_id: r.family_id, family_name: names.get(r.family_id) ?? null, amounts, total, invoices: r.invoices };
  });
  for (const b of AGING_BUCKETS) if (!ok(totals[b])) return invalid('aging totals exceed safe integer', 'field_invalid_format');
  const grand = AGING_BUCKETS.reduce((sum, b) => sum + totals[b], 0);
  if (!ok(grand) || !ok(invoice_count)) return invalid('aging totals exceed safe integer', 'field_invalid_format');
  // الأعلى مديونية الأول، والفارغ في الآخر — نفس ترتيب شاشات التحصيل.
  rows.sort((a, b) => b.total - a.total || (a.family_id < b.family_id ? -1 : 1));
  return { currency, as_of, period_start: start, period_end: end, buckets: AGING_BUCKETS, rows, totals: { ...totals, total: grand }, invoice_count, truncated: false };
}
