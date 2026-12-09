// M2-M4 (master plan batch 1): HTTP adapters over the existing ledger report, journal, period state, close checklist and lock services.
// Gate I (owner/admin) for reads, gate L (owner only) to close or reopen. The services re-check ledgerAuth themselves.
import type { RouteHandler } from '../../contracts/module';
import { financeCtx, financeReadCtx, noQuery, body, pathId } from './finance-auth';
import { readLedgerReport, readLedgerJournal, readLedgerExportLines } from './ledger-reports';
import { toCsv, toXlsx } from '../../shared/export-format';
import { readInvoiceLedger } from './invoice-page';
import { readPeriodState, changePeriodLock } from './ledger-periods';
import { readPeriodCloseChecklist } from './ledger-close-checklist';
import { readPostingDeferrals,acceptReconciliationIssue,recomputeReconciliation } from './ledger-reconciliation';
import { readLedgerAuditActors } from './ledger-audit';
import { readAgingReport } from './aging';
import { invalid, readJson } from './validation';
import { readJson as readGeneralJson } from '../../shared/body';

const one = (q: Record<string, string[]>, k: string): string | null => q[k]?.[0] ?? null;
const page = (q: Record<string, string[]>, def: number) => {
  const raw = one(q, 'limit'); if (raw === null) return def;
  if (!/^\d{1,3}$/.test(raw)) return invalid('invalid limit'); return Number(raw);
};
const period = (c: Parameters<RouteHandler>[0]) => c.req.param('period');
/** GET /billing/ledger/reports?kind&currency&period_end[&period_start][&limit][&after]. Balances take no period_start. */
export const ledgerReportRoute: RouteHandler = async (c) => {
  const ctx = await financeReadCtx(c, 'IR'), q = noQuery(c, ['kind', 'currency', 'period_start', 'period_end', 'limit', 'after']);
  return c.json(await readLedgerReport(ctx, { kind: one(q, 'kind'), currency: one(q, 'currency'), period_start: one(q, 'period_start'), period_end: one(q, 'period_end'), limit: page(q, 50), after: one(q, 'after') }));
};
/** GET /billing/aging?currency&as_of&period_start&period_end — أعمار الديون لكل أسرة (قراءة بحتة، مالك ومحاسب). */
export const agingReportRoute: RouteHandler = async (c) => {
  // قرار 5 ديسمبر: أعمار الديون قراءة للمالك والمحاسب بس — نفس بوابة الشاشة بالحرف.
  // كان على Gate IR (أي دور عنده grants) فالإدارة كانت تقدر تنادي الـAPI مباشرة رغم إن الشاشة مخفية عنها.
  const ctx = await financeReadCtx(c, 'AC'), q = noQuery(c, ['currency', 'as_of', 'period_start', 'period_end']);
  return c.json(await readAgingReport(ctx, { currency: one(q, 'currency'), as_of: one(q, 'as_of'), period_start: one(q, 'period_start'), period_end: one(q, 'period_end') }));
};
/** GET /billing/ledger/reports/export?kind&currency&period_start&period_end&format=csv|xlsx — كل الحركات المطابقة للفلاتر، مش المعروض بس. */
export const ledgerExportRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'X'), q = noQuery(c, ['kind', 'currency', 'period_start', 'period_end', 'format']);
  const format = one(q, 'format') ?? 'csv';
  if (format !== 'csv' && format !== 'xlsx') return invalid('invalid export format');
  const data = await readLedgerExportLines(ctx, { kind: one(q, 'kind'), currency: one(q, 'currency'), period_start: one(q, 'period_start'), period_end: one(q, 'period_end') });
  if ('error' in data || !('rows' in data)) return c.json(data);
  const header = ['التاريخ', 'رقم القيد', 'كود الحساب', 'اسم الحساب', 'البيان', 'المرجع', 'مدين', 'دائن', 'العملة'];
  const rows = data.rows.map((r) => [r.posting_date, r.journal_id, r.account_number ?? r.account_code, r.account_label ?? '', r.source_type + ' / ' + r.posting_kind, r.source_id, r.debit, r.credit, r.currency]);
  rows.push(['الإجماليات', '', '', '', '', '', data.debit, data.credit, data.currency]);
  const period = data.period_start ? data.period_start + '_' + data.period_end : 'حتى_' + data.period_end;
  const filename = 'دفتر_' + data.kind + '_' + data.currency + '_' + period + '.' + format;
  const body = format === 'csv' ? toCsv(header, rows) : toXlsx(header, rows, 'دفتر');
  return new Response(body, { headers: {
    'Content-Type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': 'attachment; filename*=UTF-8\'\'' + encodeURIComponent(filename),
    'Cache-Control': 'no-store',
  } });
};

export const ledgerJournalRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await readLedgerJournal(ctx, c.req.param('id'))); };
/** تبويب «القيود» في صفحة الفاتورة (تصميم #18): نفس بوابة billing.readLedger. */
export const invoiceLedgerRoute: RouteHandler = async (c) => { const ctx = await financeReadCtx(c, 'IL'); noQuery(c); return c.json(await readInvoiceLedger(ctx, pathId(c))); };
/** سجل التأجيل لمستند واحد (فاتورة/دفعة/مرتجع): التاريخ الأصلي، تاريخ الترحيل، والسبب. قراءة بس. */
export const postingDeferralsRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'I'), q = noQuery(c, ['source_type', 'source_id']);
  return c.json(await readPostingDeferrals(ctx, { source_type: q.source_type?.[0] ?? null, source_id: q.source_id?.[0] ?? null }));
};
export const ledgerPeriodStateRoute: RouteHandler = async (c) => { const ctx = await financeReadCtx(c, 'IR'); noQuery(c); return c.json(await readPeriodState(ctx, period(c))); };
/** GET /billing/ledger/periods/:period/checklist[?limit&after] where after is the JSON cursor returned as next_cursor. */
export const ledgerCloseChecklistRoute: RouteHandler = async (c) => {
  const ctx = await financeReadCtx(c, 'IR'), q = noQuery(c, ['limit', 'after']), raw = one(q, 'after');
  let after: unknown = null;
  if (raw !== null) { try { after = JSON.parse(raw); } catch { return invalid('invalid cursor'); } }
  return c.json(await readPeriodCloseChecklist(ctx, { period: period(c), limit: page(q, 50), after }));
};
/** POST /billing/ledger/reconciliation/recompute — الفترات المفتوحة بس، ويرجّع الفرق (المضاف/المتشال). */
export const recomputeReconciliationRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await recomputeReconciliation(ctx)); };
/** POST /billing/ledger/periods/:period/lock { action, expected_version, expected_locked, reason? }. Reopen requires a reason, written to the audit record. */
export const ledgerPeriodLockRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'L'); noQuery(c);
  const b = body(await readJson(c.req.raw)), allowed = ['action', 'expected_version', 'expected_locked', 'reason'];
  if (Object.keys(b).some((k) => !allowed.includes(k))) return invalid('invalid period fields');
  if (b.action === 'reopen' && typeof b.reason !== 'string') return invalid('reopen reason required','field_required','reason');
  return c.json(await changePeriodLock(ctx, { ...b, period: period(c) }));
};

// ── M5: monthly exchange rates (append-only; newest id wins for a pair and date). Read owner/admin, write owner only. ──
import { createExchangeRate, listExchangeRates } from './exchange-rates';
export const exchangeRatesRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'AF'), q = noQuery(c, ['from_currency', 'to_currency', 'limit']);
  return c.json({ rates: await listExchangeRates(ctx, { from_currency: one(q, 'from_currency'), to_currency: one(q, 'to_currency'), limit: page(q, 24) }) });
};
export const createExchangeRateRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await createExchangeRate(ctx, await readJson(c.req.raw))); };

// ── M6: financial account catalog. Owner only for reads and writes (the services require the owner themselves). ──
import { createLedgerAccount, updateLedgerAccount, listLedgerAccounts, listCashAccounts } from './ledger-catalog';
export const cashAccountsRoute: RouteHandler = async (c) => { const ctx = await financeReadCtx(c, 'IR'); noQuery(c); return c.json(await listCashAccounts(ctx)); };
export const ledgerAccountsRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'AC'); noQuery(c); return c.json(await listLedgerAccounts(ctx)); };
export const createLedgerAccountRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'L'); noQuery(c);
  const b = body(await readJson(c.req.raw));
  if (Object.keys(b).some((k) => !['code', 'label', 'account_type', 'active', 'is_cash_type', 'number'].includes(k))) return invalid('invalid account fields','field_unknown');
  return c.json(await createLedgerAccount(ctx, b));
};
export const updateLedgerAccountRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'L'); noQuery(c);
  const b = body(await readJson(c.req.raw));
  if (Object.keys(b).some((k) => !['label', 'active', 'expected_updated_at'].includes(k))) return invalid('invalid account fields','field_unknown');
  return c.json(await updateLedgerAccount(ctx, { ...b, account_id: c.req.param('id') }));
};

// ── M25: owner-only audit view (source switches, month lock/reopen, account catalog). ──
import { readInvoiceActivity, readLedgerAudit } from './ledger-audit';
/** سجل فاتورة واحدة على راوت مستقل (قرار المالك ٨ ديسمبر ٢٠٢٦): نفس شكل الحصص والاشتراكات — «1-50 من N» وأسهم. */
export const invoiceActivityRoute: RouteHandler = async (c) => {
  const ctx = await financeReadCtx(c, 'IL'), q = noQuery(c, ['limit', 'after']);
  return c.json(await readInvoiceActivity(ctx, pathId(c), page(q, 50), one(q, 'after')));
};
export const ledgerAuditRoute: RouteHandler = async (c) => {
  // قراءة: المالك والمحاسب (قرار 5 ديسمبر) — الكتابة جوّه الشاشة للمالك بس.
  const ctx = await financeReadCtx(c, 'AC'), q = noQuery(c, ['limit', 'after', 'entity', 'entity_id', 'actor', 'from', 'to', 'q']);
  // فلتر الكيان (قرار أحمد 1:40 ص): نفس المسار، مفيش مسار جديد.
  // ٩ ديسمبر ٢٠٢٦ (عيب QA R-49): المستخدم والفترة والبحث كمان على نفس المسار — فلترة على السيرفر، مفيش فلترة في الواجهة.
  return c.json(await readLedgerAudit(ctx, { limit: page(q, 50), after: one(q, 'after'), entity: one(q, 'entity'), entity_id: one(q, 'entity_id'), actor: one(q, 'actor'), from: one(q, 'from'), to: one(q, 'to'), q: one(q, 'q') }));
};
/** GET /billing/ledger/audit/actors — قايمة المنفّذين اللي لهم صفوف في السجل، لفلتر «المستخدم» (٩ ديسمبر ٢٠٢٦). */
export const ledgerAuditActorsRoute: RouteHandler = async (c) => { const ctx = await financeReadCtx(c, 'AC'); noQuery(c); return c.json(await readLedgerAuditActors(ctx)); };

// ── M8/M9/M10: owner-entered gateway fee, opening balances and internal transfers. ──
import { postInvoiceOpeningBalance } from './invoice-opening';
import { setOpeningBalance, listOpeningBalances, transferBetweenAccounts, recordGatewayFee, reconcileAccount, listReconciliations } from './ledger-treasury';
export const openingBalancesRoute: RouteHandler = async (c) => { const ctx = await financeReadCtx(c, 'AC'); noQuery(c); return c.json(await listOpeningBalances(ctx)); };
export const postInvoiceOpeningBalanceRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await postInvoiceOpeningBalance(ctx, body(await readJson(c.req.raw)))); };
export const setOpeningBalanceRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await setOpeningBalance(ctx, body(await readJson(c.req.raw)))); };
export const accountTransferRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await transferBetweenAccounts(ctx, body(await readJson(c.req.raw)))); };
export const gatewayFeeRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await recordGatewayFee(ctx, body(await readJson(c.req.raw)))); };
export const accountReconciliationsRoute: RouteHandler = async (c) => { const ctx = await financeReadCtx(c, 'AC'), q = noQuery(c, ['period']); return c.json(await listReconciliations(ctx, { period: one(q, 'period') })); };
export const acceptReconciliationIssueRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await acceptReconciliationIssue(ctx, body(await readJson(c.req.raw)))); };
export const reconcileAccountRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await reconcileAccount(ctx, body(await readJson(c.req.raw)))); };

// ── M32/M33: FX conversion between a USD and an EGP account; owner drawings and contributions (owner only). ──
import { convertCurrency, recordOwnerDrawing, recordOwnerContribution } from './ledger-fx';
export const fxConversionRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await convertCurrency(ctx, body(await readJson(c.req.raw)))); };
export const ownerDrawingRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await recordOwnerDrawing(ctx, body(await readJson(c.req.raw)))); };
export const ownerContributionRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await recordOwnerContribution(ctx, body(await readJson(c.req.raw)))); };

// ── QA-I28: post the missing journal for a payment/refund/invoice (owner only, reason required, audited). ──
import { postMissingJournal } from './ledger-reconciliation';
export const postMissingJournalRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await postMissingJournal(ctx, body(await readJson(c.req.raw)))); };
// ── M45: manual rate (owner only) and manual-rate days per month. ──
import { recordManualRate, readManualRateDays } from './exchange-rates-manual';
export const manualRateRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await recordManualRate(ctx, body(await readGeneralJson(c.req.raw)))); };
export const manualRateDaysRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); return c.json(await readManualRateDays(ctx, { period: new URL(c.req.url).searchParams.get('period') })); };

// ── M44: FX source settings (owner only for changes and the test). ──
import { listFxSources, setFxSourceEnabled, testFxSource } from './fx-settings';
export const fxSourcesRoute: RouteHandler = async (c) => { const ctx = await financeReadCtx(c, 'AC'); noQuery(c); return c.json(await listFxSources(ctx)); };
export const fxSourceEnableRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await setFxSourceEnabled(ctx, body(await readJson(c.req.raw)))); };
export const fxSourceTestRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await testFxSource(ctx, body(await readJson(c.req.raw)))); };
import { previewCsv, applyCsvRow } from './ledger-csv-import';
export const ledgerCsvPreviewRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await previewCsv(ctx, body(await readJson(c.req.raw)))); };
export const ledgerCsvApplyRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await applyCsvRow(ctx, body(await readJson(c.req.raw)))); };
// ── QA-I28: post the missing journal for a payment/refund/invoice (owner only, reason required, audited). ──
