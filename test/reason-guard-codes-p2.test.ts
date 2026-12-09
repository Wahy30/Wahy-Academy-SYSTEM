// ٩ ديسمبر ٢٠٢٦ (D4 مرحلة ٢): أكواد حراس الكتابة في الـ٢٠ ملف الباقيين.
// ٣٩ حارس بقى شايل كود بيقول إيه اللي اتغيّر، و١٤ حارس سايبين بالنص العام بقرار مكتوب هنا.
import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { API_ERROR_REASONS, type ApiError } from '../src/contracts/api';
import { REASON_TEXT } from '../src/shared/reason-text';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/reports/module';
import ad_spend_ledgerSrc from '../src/modules/billing/ad-spend-ledger.ts?raw';
import ad_spendSrc from '../src/modules/billing/ad-spend.ts?raw';
import departmentsSrc from '../src/modules/billing/departments.ts?raw';
import exchange_rates_manualSrc from '../src/modules/billing/exchange-rates-manual.ts?raw';
import exchange_ratesSrc from '../src/modules/billing/exchange-rates.ts?raw';
import fx_rates_dailySrc from '../src/modules/billing/fx-rates-daily.ts?raw';
import fx_settingsSrc from '../src/modules/billing/fx-settings.ts?raw';
import handlersSrc from '../src/modules/billing/handlers.ts?raw';
import invoice_draftsSrc from '../src/modules/billing/invoice-drafts.ts?raw';
import invoice_issuanceSrc from '../src/modules/billing/invoice-issuance.ts?raw';
import ledger_catalogSrc from '../src/modules/billing/ledger-catalog.ts?raw';
import ledger_legacySrc from '../src/modules/billing/ledger-legacy.ts?raw';
import ledger_periodsSrc from '../src/modules/billing/ledger-periods.ts?raw';
import ledger_postingSrc from '../src/modules/billing/ledger-posting.ts?raw';
import ledger_treasurySrc from '../src/modules/billing/ledger-treasury.ts?raw';
import price_confirmationSrc from '../src/modules/billing/price-confirmation.ts?raw';
import pricesSrc from '../src/modules/billing/prices.ts?raw';
import rejection_reasonsSrc from '../src/modules/billing/rejection-reasons.ts?raw';
import requestsSrc from '../src/modules/billing/requests.ts?raw';
import serviceSrc from '../src/modules/billing/service.ts?raw';

const NEW_CODES = ['ledger_changed', 'department_changed', 'rejection_reason_changed'] as const;
const FAILING = 'SELECT 1 WHERE 0=1';

const SOURCES: Array<[string, string]> = [
  ["ad-spend-ledger.ts", ad_spend_ledgerSrc],
  ["ad-spend.ts", ad_spendSrc],
  ["departments.ts", departmentsSrc],
  ["exchange-rates-manual.ts", exchange_rates_manualSrc],
  ["exchange-rates.ts", exchange_ratesSrc],
  ["fx-rates-daily.ts", fx_rates_dailySrc],
  ["fx-settings.ts", fx_settingsSrc],
  ["handlers.ts", handlersSrc],
  ["invoice-drafts.ts", invoice_draftsSrc],
  ["invoice-issuance.ts", invoice_issuanceSrc],
  ["ledger-catalog.ts", ledger_catalogSrc],
  ["ledger-legacy.ts", ledger_legacySrc],
  ["ledger-periods.ts", ledger_periodsSrc],
  ["ledger-posting.ts", ledger_postingSrc],
  ["ledger-treasury.ts", ledger_treasurySrc],
  ["price-confirmation.ts", price_confirmationSrc],
  ["prices.ts", pricesSrc],
  ["rejection-reasons.ts", rejection_reasonsSrc],
  ["requests.ts", requestsSrc],
  ["service.ts", serviceSrc]
];

// عدد مرات كل كود في كل ملف — أي كود بيتكتب لحارس غلط (أو حارس بيتسيب من غير كود) بيغيّر الرقم.
const FILE_CODE_COUNTS: Array<[string, string, number]> = [
  ["departments.ts", "department_changed", 2],
  ["departments.ts", "staff_changed", 1],
  ["exchange-rates-manual.ts", "rate_changed", 6],
  ["exchange-rates.ts", "rate_changed", 5],
  ["invoice-drafts.ts", "family_changed", 1],
  ["invoice-issuance.ts", "family_changed", 1],
  ["invoice-issuance.ts", "staff_changed", 1],
  ["invoice-issuance.ts", "subscription_changed", 1],
  ["ledger-catalog.ts", "ledger_changed", 2],
  ["ledger-legacy.ts", "period_changed", 2],
  ["ledger-periods.ts", "period_changed", 1],
  ["ledger-posting.ts", "period_changed", 1],
  ["ledger-treasury.ts", "ledger_changed", 1],
  ["price-confirmation.ts", "price_changed", 1],
  ["prices.ts", "price_changed", 1],
  ["rejection-reasons.ts", "rejection_reason_changed", 1],
  ["requests.ts", "family_changed", 1],
  ["service.ts", "ledger_changed", 2],
];

// المواضع المعتمدة واحد واحد، وخصوصًا الشروط المركّبة. null = حارس سايبينه بالنص العام عن قصد.
const SITES: Array<[string, string, string | null]> = [
  ["invoice-issuance.ts", "tx.assert(ACTOR_SQL,actorArgs, 'staff_changed')", "staff_changed"],
  ["invoice-issuance.ts", "tx.assert(LIVE_FAMILY_SQL,[family], 'family_changed')", "family_changed"],
  ["invoice-issuance.ts", "tx.assert(overlapSql,periodArgs)", null],
  ["invoice-issuance.ts", "tx.assert(LINE_SQL,args, 'subscription_changed')", "subscription_changed"],
  ["invoice-issuance.ts", "tx.assert(SUB_LINE_NO_OVERLAP_SQL,subArgs)", null],
  ["exchange-rates-manual.ts", "tx.assert(\"SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND effective_date=?1 AND status='accepted' AND source NOT LIKE 'manual%' AND rate_scaled BETWEEN \"+DIRECTION_BOUNDS['USD:EGP']![0]+\" AND \"+DIRECTION_BOUNDS['USD:EGP']![1]+\")\",[day], 'rate_changed')", "rate_changed"],
  ["exchange-rates-manual.ts", "tx.assert(`SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND status<>'held' AND effective_date<=?1 AND rate_scaled BETWEEN ${DIRECTION_BOUNDS['USD:EGP']![0]} AND ${DIRECTION_BOUNDS['USD:EGP']![1]})`,[day], 'rate_changed')", "rate_changed"],
  ["exchange-rates-manual.ts", "tx.assert(`SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND status<>'held' AND effective_date>?1 AND rate_scaled BETWEEN ${DIRECTION_BOUNDS['USD:EGP']![0]} AND ${DIRECTION_BOUNDS['USD:EGP']![1]})`,[day], 'rate_changed')", "rate_changed"],
  ["ledger-periods.ts", "tx.assert('SELECT 1 WHERE COALESCE((SELECT MAX(version) FROM period_lock_actions WHERE period=?1),0)=?2 AND EXISTS(SELECT 1 FROM ledger_effective_period_locks WHERE period=?1)=?3',[period,old.version,old.locked], 'period_changed')", "period_changed"],
  ["prices.ts", "tx.assert(dup, args)", null],
  ["prices.ts", "tx.assert(free, [id])", null],
  ["departments.ts", "tx.assert('SELECT 1 WHERE NOT EXISTS('+STAFF_ERASE_OPEN+')',[staffId])", null],
  ["rejection-reasons.ts", "tx.assert(sameRow,expected, 'rejection_reason_changed')", "rejection_reason_changed"],
  ["rejection-reasons.ts", "tx.assert(otherActive,[key])", null],
  ["requests.ts", "tx.assert('SELECT 1 FROM families WHERE id=? AND deleted_at IS NULL AND '+s.sql,[v.family_id,...s.params], 'family_changed')", "family_changed"],
  ["requests.ts", "tx.assert(\"SELECT 1 FROM payment_requests WHERE id=?1 AND status='pending' AND family_id=?2 AND created_by<>?3\",[id,r.family_id,decidedBy])", null],
  ["service.ts", "tx.assert(\"SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM payments WHERE external_ref=?1 AND currency=?2 AND COALESCE(account_id,'')=COALESCE(?3,'') AND deleted_at IS NULL)\",[externalRef,v.currency,accountId])", null],
  ["ledger-treasury.ts", "tx.assert('SELECT 1 WHERE ('+LEDGER_BAL+')=?4',[a.id,c,v.period,ledger], 'ledger_changed')", "ledger_changed"],
  ["ad-spend-ledger.ts", "tx.assert('SELECT 1 FROM ad_spend_entries WHERE id=?1 AND amount=?2 AND currency=?3 AND day=?4',[id,e.amount,e.currency,e.day])", null],
  ["ad-spend.ts", "tx.assert('SELECT 1 WHERE ('+LATEST.replace('SELECT *','SELECT id')+') IS ?4',[...KEY_ARGS(k),latest?.id??null])", null],
  ["fx-settings.ts", "tx.assert('SELECT 1 FROM fx_source_settings WHERE code=?1 AND updated_at=?2 AND enabled=?3',[code,old.updated_at,old.enabled])", null],
  ["ad-spend-ledger.ts", "tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ad_spend_postings WHERE id=?1)',[id])", null],
  ["prices.ts", "tx.assert(\"SELECT 1 FROM packages WHERE id=?1 AND active=1 AND deleted_at IS NULL\", [v.package_id])", null],
  ["rejection-reasons.ts", "tx.assert('SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM payment_rejection_reasons WHERE code=?1)',[key])", null],
  ["handlers.ts", "tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1'+NOTE_SCOPE+')',[familyId,cursor])", null],
  ["handlers.ts", "tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1'+NOTE_SCOPE+' AND id<=?3 AND id NOT IN (SELECT value FROM json_each(?4)))',[familyId,cursor,last,JSON.stringify(ids)])", null],
  ["handlers.ts", "tx.assert(CANONICAL_FAMILY_SQL,[final])", null],
  ["handlers.ts", "tx.assert('SELECT 1 FROM families WHERE id=?1 AND anonymized_at IS ?2',[final,target!.anonymized_at])", null],
  ["handlers.ts", "tx.assert(erased,[familyId])", null],
  ["fx-rates-daily.ts", "tx.assert(\"SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND effective_date=?1 AND status='manual' AND rate_scaled BETWEEN \"+DIRECTION_BOUNDS['USD:EGP']![0]+\" AND \"+DIRECTION_BOUNDS['USD:EGP']![1]+\")\",[today])", null],
  ["fx-rates-daily.ts", "tx.assert(`SELECT 1 WHERE (${idOnlySql(LAST)})=?2`,[today,last.id])", null],
  ["fx-rates-daily.ts", "tx.assert(`SELECT 1 WHERE NOT EXISTS(${LAST})`,[today])", null],
];

function src(name: string): string {
  const hit = SOURCES.find(([n]) => n === name);
  if (!hit) throw new Error('source not imported: ' + name);
  return hit[1];
}

it('الأكواد التلاتة الجديدة معرّفة ولها نص عربي ومش مكرر', () => {
  const texts = Object.values(REASON_TEXT);
  for (const c of NEW_CODES) {
    expect(API_ERROR_REASONS).toContain(c);
    expect(REASON_TEXT[c]).toMatch(/[\u0600-\u06FF]/);
    expect(texts.filter((t) => t === REASON_TEXT[c]).length, c).toBe(1);
  }
});

it('الحارس بيرجّع كود مرحلة ٢ اللي اتمرر له بالظبط', async () => {
  for (const code of NEW_CODES) {
    const tx = new TxImpl({ db: env.DB, module: def, actor: 'user:u_admin' });
    tx.assert(FAILING, [], code);
    tx.audit({ entity: 'reports_daily', entityId: 'x', action: 'test' });
    const err = (await tx.commit().then(() => null, (e) => e)) as ApiError;
    expect(err?.reasonCode, code).toBe(code);
    expect(err?.message, code).toBe(REASON_TEXT[code]);
  }
});

it('توزيع الأكواد على الملفات زي المعتمد بالظبط', () => {
  let total = 0;
  for (const [file, code, n] of FILE_CODE_COUNTS) {
    const needle = ", '" + code + "')";
    const got = src(file).split(needle).length - 1;
    expect(got, file + ' → ' + code).toBe(n);
    total += n;
  }
  expect(total).toBe(31);
});

it('كل موضع معتمد شايل الكود بتاعه، والمواضع العامة من غير كود', () => {
  let general = 0;
  for (const [file, fragment, code] of SITES) {
    const present = src(file).includes(fragment);
    expect(present, file + ': ' + fragment).toBe(true);
    if (code === null) {
      general += 1;
      // مفيش كود تالت: الحارس بيرجع النص العام من messages.ts
      expect(/,\s*'[a-z_]+'\)$/.test(fragment), file + ' مش المفروض ياخد كود').toBe(false);
    } else {
      expect(fragment.endsWith(", '" + code + "')"), file + ' → ' + code).toBe(true);
    }
  }
  expect(general).toBe(22);
});
