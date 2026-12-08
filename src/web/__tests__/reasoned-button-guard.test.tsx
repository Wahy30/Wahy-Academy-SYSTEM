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

/** الطبقة المشتركة (الآلية نفسها، مفيش route بيشاور على حاجة جواها) المسموحلها تستورد disabled-reason مباشرة. */
const SHARED = [/^src\/web\/disabled-reason\.tsx$/, /^src\/web\/actions\//, /^src\/web\/form\//, /^src\/web\/control-panel\//, /^src\/web\/ControlPanel\.tsx$/];

/** شاشات لسه بتستورد disabled-reason مباشرة — بتقل بس. كل اسم فوقه سبب وجوده؛ اسم من غير سبب ممنوع. */
const PENDING_MIGRATION: readonly string[] = [
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/billing/ui/AdSpend.tsx',
  // ملف ممنوع اللمس دلوقتي (شغال فيه حد تاني) — يتنقل لما يتفك
  'src/modules/billing/ui/Corrections.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/billing/ui/ExchangeRates.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/billing/ui/Expenses.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/billing/ui/FxRateSettings.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/billing/ui/LedgerReports.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/billing/ui/Prices.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/billing/ui/Staff.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/billing/ui/StaffPayroll.tsx',
  // سبب «رصيد الأسرة» لسه محسوب محليًا؛ مستني نقل الحساب لـ invoice-page.ts (ممنوع دلوقتي)
  'src/modules/billing/ui/invoice/InvoicePageScreen.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/billing/ui/invoice/IssueInvoice.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/conversations/ui/Broadcasts.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/families/ui/Families.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/imports/ui/MappingEditor.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/subscriptions/ui/LessonActions.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/subscriptions/ui/LessonLink.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/subscriptions/ui/ProgressReportPage.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/subscriptions/ui/ScheduleEditor.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/tasks/ui/TaskFields.tsx',
  // مش منقول بعد — مستني السيرفر يبعت actions للشاشة دي
  'src/modules/tasks/ui/TaskForms.tsx',
];
/**
 * قرار المالك ٨ ديسمبر ٢٠٢٦ (١:٥٢ م): زرار الاستئناف بعد المراجعة بقى **كومبوننت واحد** `ResumeAfterReview`.
 * الزراير دي بتصفّر حالة طلب محلي (`mutation.resetAfterReview()`) — مش فعل سيرفر — واللي بيختلف بين
 * الشاشات هو اللي بيحصل بعد فكّ القفل، وبييجي من الشاشة كـ`onResume`. فمكانها الكومبوننت:
 * ممنوع `<button>` بإيد الشاشة، وممنوع `ActionButton` مباشرة (الاستثناء القديم اتشال بقرار المالك).
 * أي موضع جديد للاستئناف بعد المراجعة يتضاف هنا بالاسم، ويستخدم الكومبوننت.
 */
const RESUME_FILES: readonly string[] = [
  'src/modules/billing/ui/MetaSpend.tsx',
  'src/modules/billing/ui/PaymentRequests.tsx',
  'src/modules/conversations/ui/shared.tsx',
  'src/modules/families/ui/FamilyDetail.tsx',
  'src/modules/families/ui/PreapprovedMessages.tsx',
  'src/modules/meta/ui/MetaConnection.tsx',
  'src/modules/tasks/ui/Tasks.tsx',
  'src/modules/teachers/ui/Teachers.tsx',
  'src/modules/trials/ui/Trials.tsx',
];

it('زرار الاستئناف بعد المراجعة من الكومبوننت الواحد — مش <button> خام ولا ActionButton مباشرة', () => {
  for (const p of RESUME_FILES) {
    const src = readFileSync(join(root, p), 'utf8');
    expect(src, p).toMatch(/<ResumeAfterReview\b/);
    expect(src, p).not.toMatch(/<button[^>]*onClick=\{[^}]*resetAfterReview/);
    expect(src, p).not.toMatch(/<ActionButton[^>]*resetAfterReview/);
  }
});

/** الحد الأعلى للقايمة: بيتنقص بس مع كل ترحيل، وممنوع يزيد. */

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
});

it('كل اسم في قايمة الاستثناء فوقه تعليق بسبب وجوده', () => {
  const source = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  for (const p of PENDING_MIGRATION) expect(source, p).toMatch(new RegExp("\\n  // [^\\n]{8,}\\n  '" + p.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + "',"));
});
