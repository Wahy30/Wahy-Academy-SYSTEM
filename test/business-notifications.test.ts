// إشعارات الأعمال — المرحلة الأولى (قرار لجنة 7 ديسمبر 2026): عشرة أحداث فورية بتتصنّف «مالية/أعمال»
// في نفس مركز الإشعارات، وكل حدث بيفتح الشاشة اللي بتخصه. التست بيحرس التصنيف والخطورة واللينك لكل حدث،
// وإن مفيش حدث اتسجل مرتين بمفتاح واحد.
// ٨ ديسمبر ٢٠٢٦: `readFileSync` بيفشل جوّه بيئة الوركر (الـfs shim بيرمي «no such file or directory, readAll»
// حتى للملفات اللي موجودة)، فالملفين بيتقروا كـ`?raw` وقت البناء — نفس المحتوى الحرفي والفحص زي ما هو.
// @ts-expect-error امتداد ?raw مش معروف للـTS، بس Vite بيحوّله لنص وقت البناء.
import alertsSrc from '../src/modules/tasks/business-alerts.ts?raw';
// @ts-expect-error نفس السبب.
import moduleSrc from '../src/modules/tasks/module.ts?raw';
import { describe, expect, it } from 'vitest';
import { categorySql, classifyNotification, NOTIFICATION_CATEGORY_FILTERS, NOTIFICATION_CATEGORY_LABELS, NOTIFICATION_RULES, SEVERITY_RANK } from '../src/shared/system-notifications';

const cases: [string, 'critical' | 'warning', string][] = [
  ['approval_requested:inv-1', 'warning', 'tasks'],
  ['payment_reversed:pay-1', 'warning', 'billing'],
  ['payment_refunded:pay-1', 'warning', 'billing'],
  ['reconciliation_diff:2026-12', 'warning', 'ledgerReports'],
  ['treasury_issue:2026-12', 'critical', 'ledgerReports'],
  ['permission_changed:user-1', 'warning', 'settings'],
  ['period_reopened:2026-11', 'critical', 'ledgerReports'],
  ['ledger_unposted:mov-1', 'warning', 'ledgerReports'],
  ['posting_failed:mov-1', 'critical', 'ledgerReports'],
  ['invoice_cancelled:INV/2026/00001', 'warning', 'billing'],
  ['invoice_amount_changed:INV/2026/00001', 'warning', 'billing'],
  ['family_stopped:fam-1', 'warning', 'billing'],
  ['attendance_expired_subscription:sub-1', 'warning', 'billing'],
  ['invoice_issue_failed:INV/2026/00002', 'critical', 'billing'],
  ['auto_renewal_failed:sub-1', 'critical', 'billing'],
];

describe('تصنيف إشعارات الأعمال', () => {
  it.each(cases)('%s → مالية/أعمال + %s + %s', (key, severity, link) => {
    const c = classifyNotification(key);
    expect(c.category).toBe('business');
    expect(c.severity).toBe(severity);
    expect(c.link).toBe(link);
    expect(SEVERITY_RANK[c.severity]).toBeLessThanOrEqual(2);
  });

  it('التصنيف الجديد ظاهر باسمه في المركز', () => {
    expect(NOTIFICATION_CATEGORY_LABELS.business).toBe('مالية/أعمال');
  });

  it('مفيش مفتاح مكرر في القواعد (أول مطابق بيكسب، فالتكرار بيضيّع قاعدة)', () => {
    const prefixes = NOTIFICATION_RULES.map(r => r.prefix);
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  it('مفتاح مش متسجل بيرجع للتصنيف الافتراضي، مش business', () => {
    expect(classifyNotification('something_else:1').category).toBe('system');
  });
});

describe('فلتر التصنيف في SQL بيمشي على نفس قاعدة القراءة', () => {
  it('«الكل» مالوش شرط', () => {
    expect(categorySql('n.dedupe_key', 'all')).toBeNull();
  });

  it('تصنيف الأعمال بيطابق بادئاته بس', () => {
    const sql = categorySql('n.dedupe_key', 'business')!;
    for (const prefix of ['approval_requested:', 'treasury_issue:', 'period_reopened:', 'auto_renewal_failed:'])
      expect(sql).toContain(`substr(n.dedupe_key, 1, ${prefix.length}) = '${prefix}'`);
    expect(sql).not.toContain('cron_5m_failed');
    expect(sql).not.toContain('portal_login_flood');
  });

  it('«system» هو الافتراضي: عكس كل البادئات', () => {
    const sql = categorySql('n.dedupe_key', 'system')!;
    expect(sql).toMatch(/^\(substr\(n\.dedupe_key, 1, \d+\) <> '/);
    for (const r of NOTIFICATION_RULES) expect(sql).toContain(`<> '${r.prefix}'`);
  });

  it('كل تصنيف في الفلتر ليه شرط أو هو «الكل»', () => {
    for (const c of NOTIFICATION_CATEGORY_FILTERS) {
      if (c === 'all') continue;
      expect(categorySql('n.dedupe_key', c), c).toMatch(/^\(/);
    }
  });
});

describe('مفاتيح إشعارات الأعمال اللي بتتكتب فعلاً بتتصنّف «مالية/أعمال»', () => {
  const src = alertsSrc;
  const prefixes = [...src.matchAll(/dedupeKey: `([a-z_]+):/g)].map(m => m[1]! + ':');
  it('فيه مفاتيح اتقرت من الملف', () => { expect(prefixes.length).toBeGreaterThanOrEqual(3); });
  it.each(prefixes)('%s → business', prefix => { expect(classifyNotification(prefix).category).toBe('business'); });
  it('الثلاث أحداث متسجلين في موديول المهام', () => {
    const mod = moduleSrc;
    expect(mod).toMatch(/'payment\.refunded': 'onPaymentRefunded'/);
    expect(mod).toMatch(/'subscription\.stopped': 'onSubscriptionStopped'/);
    expect(mod).toMatch(/'lesson\.held': 'onLessonOnDeadSubscription'/);
    expect(mod).toMatch(/onPaymentRefunded, onSubscriptionStopped, onLessonOnDeadSubscription/);
  });
});
