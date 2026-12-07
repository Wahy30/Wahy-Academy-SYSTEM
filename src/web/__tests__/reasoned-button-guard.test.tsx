// @vitest-environment node
// حارس «كومبوننت زراير واحد» (قرار أحمد ٧ ديسمبر ٢٠٢٦):
// الشاشات بتستخدم ActionButton من src/web/actions بس. ReasonedButton / reasonAttrs / DisabledReason
// (src/web/disabled-reason.tsx) جوه الطبقة المشتركة بس.
// القايمة تحت = الشاشات اللي لسه متنقلتش. ممنوع تكبر: كل شاشة بتتنقل بتخرج منها في نفس الكوميت.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));

/** الطبقة المشتركة المسموحلها تستورد disabled-reason مباشرة. */
const SHARED = [/^src\/web\/disabled-reason\.tsx$/, /^src\/web\/actions\//, /^src\/web\/form\//, /^src\/web\/control-panel\//, /^src\/web\/ControlPanel\.tsx$/];

/** شاشات لسه بتستورد disabled-reason مباشرة — بتقل بس. */
const PENDING_MIGRATION: readonly string[] = [
  'src/modules/billing/ui/AdSpend.tsx',
  'src/modules/billing/ui/Corrections.tsx',
  'src/modules/billing/ui/ExchangeRates.tsx',
  'src/modules/billing/ui/Expenses.tsx',
  'src/modules/billing/ui/FxRateSettings.tsx',
  'src/modules/billing/ui/LedgerReports.tsx',
  'src/modules/billing/ui/PaymentForm.tsx',
  'src/modules/billing/ui/Prices.tsx',
  'src/modules/billing/ui/Staff.tsx',
  'src/modules/billing/ui/StaffPayroll.tsx',
  'src/modules/billing/ui/invoice/InvoicePageScreen.tsx',
  'src/modules/billing/ui/invoice/IssueInvoice.tsx',
  'src/modules/conversations/ui/Broadcasts.tsx',
  'src/modules/core/ui/Account.tsx',
  'src/modules/core/ui/Users.tsx',
  'src/modules/families/ui/Families.tsx',
  'src/modules/imports/ui/MappingEditor.tsx',
  'src/modules/subscriptions/ui/LessonActions.tsx',
  'src/modules/subscriptions/ui/LessonLink.tsx',
  'src/modules/subscriptions/ui/ProgressReportPage.tsx',
  'src/modules/subscriptions/ui/ScheduleEditor.tsx',
  'src/modules/tasks/ui/TaskFields.tsx',
  'src/modules/tasks/ui/TaskForms.tsx',
];
/** الحد الأعلى للقايمة: بيتنقص بس مع كل ترحيل، وممنوع يزيد. */
const MAX_PENDING = 23;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const rel = dir + '/' + name;
    if (name === 'node_modules' || name === '__tests__') continue;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx|js|jsx|mts|cts)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(rel);
  }
  return out;
}
// أي استيراد أو re-export أو import() لملف disabled-reason، بأي مسار نسبي.
const IMPORTS_REASON = /(?:from\s*|import\s*\(\s*|import\s+)['"`][^'"`]*\/disabled-reason(?:\.tsx?)?['"`]/;

const offenders = walk('src').filter(p => !SHARED.some(r => r.test(p)) && IMPORTS_REASON.test(readFileSync(join(root, p), 'utf8'))).sort();

it('مفيش شاشة جديدة بتستورد ReasonedButton/reasonAttrs/DisabledReason مباشرة — استخدم ActionButton', () => {
  expect(offenders.filter(p => !PENDING_MIGRATION.includes(p))).toEqual([]);
});

it('قايمة الاستثناء صادقة: كل اسم فيها لسه بيستورد فعلًا (اللي اتنقل يخرج في نفس الكوميت)', () => {
  expect(PENDING_MIGRATION.filter(p => !offenders.includes(p))).toEqual([]);
});

it('قايمة الاستثناء مبتكبرش', () => {
  expect(new Set(PENDING_MIGRATION).size).toBe(PENDING_MIGRATION.length);
  expect(PENDING_MIGRATION.length).toBeLessThanOrEqual(MAX_PENDING);
});
