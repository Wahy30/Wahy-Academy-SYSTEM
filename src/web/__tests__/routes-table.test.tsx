// جدول المسارات هو المصدر الوحيد لهوية المسار واسمه (م١، تصميم ٧ ديسمبر 2026).
// التست ده بيقفل شرط التصميم: لكل مسار، آخر عنصر في الشريط هو عنوان الشاشة، والشريط مفيهوش
// عنصرين متتاليين بنفس الاسم ونفس الوجهة، ومفيش مسار بيتولد من غير سطر في الجدول.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { Breadcrumbs } from '../Breadcrumbs';
import { ScreenTitle } from '../ScreenTitle';
import { PAGES, ROUTES, pageLabel, routeLabel } from '../routes';
import { resolveTrail, trailTitle } from '../routes/resolve';
import { DETAIL_PARENT, SECTIONS, itemPages, sectionForRoute } from '../shell/sections';
import { canOpenRoute, type Page } from '../access';
import { routeAccess } from '../routes';
import type { PageArgs } from '../hash-route';
import type { Me } from '../api';

let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); vi.resetModules(); });

// الشريط قبل التغيير (النسخة اللي كانت في ControlPanel) — بنقارن بيها عشان نتأكد إن م١ مش غيّر الشكل.
function legacyLabels(page: Page, args: PageArgs, record?: string): string[] {
  const section = sectionForRoute(page, args);
  const parent = DETAIL_PARENT[page];
  if (parent) {
    return [...(section.home !== parent ? [section.label] : []), pageLabel(parent), record ?? pageLabel(page)];
  }
  return [...[section.label, pageLabel(page)], ...(record ? [record] : [])];
}

it('every page has one primary route, and the page name is the route name', () => {
  for (const p of PAGES) {
    const primary = ROUTES.filter((r) => r.page === p.key && !r.args);
    expect(primary, 'مسار أساسي واحد للصفحة ' + p.key).toHaveLength(1);
    expect(primary[0]!.label).toBe(p.label);
    expect(pageLabel(p.key)).toBe(p.label);
  }
});

it('every route points at a real parent, and the trail ends with the route name', () => {
  for (const r of ROUTES) {
    if (r.parent) expect(ROUTES.some((x) => x.key === r.parent), 'أب موجود: ' + r.parent).toBe(true);
    const trail = resolveTrail(r.page, r.args ?? {});
    expect(trailTitle(trail), 'آخر عنصر في الشريط = اسم المسار ' + r.key).toBe(routeLabel(r.page, r.args ?? {}));
  }
});

// مسار اتغيّر مكانه بالإيد في الشاشة قبل م١: كشف الحساب كان الشريط فيه «الداشبورد › كشف حساب الأسرة» لأن
// الشاشة كانت بتكتب مصفوفتها بنفسها (وكان ناقص «الحسابات ›»). قرار أحمد 7 ديسمبر 2026 (8:28 م): المسار من
// الراوتر، فبقى «الحسابات › فواتير الأسر › كشف حساب الأسرة» — متقفول عليه بالحرف تحت.
const MOVED_ROUTES = new Set(['billingStatement']);

it('the trail is the same as the bar before the change (zero visual change in م١)', () => {
  for (const r of ROUTES) {
    const args = r.args ?? {};
    // مسارات الحالة (`args` فيها '*') اتولدت في م٤، مالهاش خط أساس في م١ — بيتقفل عليها في تست لوحدها تحت.
    // مسارات السجل/الحالة اتولدت في م٤، مالهاش خط أساس في م١ (بيتقفل عليها في تستات م٤ فوق).
    if ('record' in args || Object.values(args).includes('*')) continue;
    if (MOVED_ROUTES.has(r.key)) continue;
    // التابات بتعلن نفسها كسجل من الشاشة في المرحلة دي، فالشكل اللي بيتعرض هو «بسجل»؛ بدون سجل هي مسألة م٢.
    if (!r.args?.tab) expect(resolveTrail(r.page, args).map((c) => c.label), 'بدون سجل: ' + r.key).toEqual(legacyLabels(r.page, args));
    // الشاشة لسه بتمرر اسم السجل/التاب بنفسها في المرحلة دي، والنتيجة بالحرف زي الأول.
    expect(resolveTrail(r.page, args, { deeper: { label: 'سجل تجريبي' } }).map((c) => c.label), 'بسجل: ' + r.key)
      .toEqual(legacyLabels(r.page, args, 'سجل تجريبي'));
  }
});

it('كشف حساب الأسرة: مساره من الجدول — «الحسابات › فواتير الأسر › كشف حساب الأسرة»', () => {
  // الشاشة مش بتمرر سجل: اسم الأسرة سطر وصف، مش جزء من المسار (كان بيدي «كشف الحساب» في الآخر).
  const trail = resolveTrail('billingStatement', { record: 'f1' });
  expect(trail.map((c) => c.label)).toEqual(['الحسابات', 'فواتير الأسر', 'كشف حساب الأسرة']);
  // آخر جزء هوية الصفحة، ومطابق لعنوانها الكبير.
  expect(trailTitle(trail)).toBe('كشف حساب الأسرة');
});

it('no two consecutive crumbs carry the same name and the same destination', () => {
  // المسارات اللي فيها التكرار ده دلوقتي: القسم هو نفسه الصفحة، فالاسم بيتكرر حرفيًا.
  // م١ مش بيغيّر الشكل، فالقايمة دي مثبتة بالحرف: مسار جديد يدخلها بيفشّل التست، وواحد يتصلح لازم يتشال منها.
  const offenders = ROUTES.filter((r) => {
    const trail = resolveTrail(r.page, r.args ?? {});
    return trail.some((c, i) => i > 0 && c.label === trail[i - 1]!.label && c.page === trail[i - 1]!.page);
  }).map((r) => r.key);
  expect(offenders).toEqual(['reports', 'settings']);
});

it('a tab route takes its name from the table once the screen stops passing one (ready for م٢)', () => {
  expect(resolveTrail('billing', { tab: 'payments' }).map((c) => c.label)).toEqual(['الحسابات', 'فواتير الأسر', 'سجل المدفوعات']);
  expect(resolveTrail('billing', { tab: 'requests' }).map((c) => c.label)).toEqual(['الحسابات', 'فواتير الأسر', 'مراجعة طلبات الدفع']);
  // ودلوقتي الشاشة لسه بتمرر تابها كسجل: نفس الاسم بالحرف، مش اسمين.
  expect(resolveTrail('billing', { tab: 'requests' }, { deeper: { label: 'مراجعة طلبات الدفع' } }).map((c) => c.label))
    .toEqual(['الحسابات', 'فواتير الأسر', 'مراجعة طلبات الدفع']);
});

it('an unknown route falls back to the menu root plus the record name, not to an empty bar', () => {
  const fallback = resolveTrail('لا-يوجد' as Page, {}, { deeper: { label: 'سجل تجريبي' } });
  expect(fallback.map((c) => c.label)).toEqual([SECTIONS[0]!.label, 'سجل تجريبي']);
  expect(fallback[0]!.page).toBe(SECTIONS[0]!.home);
});

it('صلاحية التاب بثلاث قيم: مسموح للمالك والأدمن، قراءة بس للمحاسب، والمبيعات قرار مفتوح', () => {
  const admin = { user: { id: 'u1', role: 'admin' }, permissions: ['billing.read'] } as unknown as Me;
  const owner = { user: { id: 'u3', role: 'owner' }, permissions: ['billing.read'] } as unknown as Me;
  const accountant = { user: { id: 'u2', role: 'accountant' }, permissions: ['billing.read'] } as unknown as Me;
  const sales = { user: { id: 'u4', role: 'sales' }, permissions: ['billing.read'] } as unknown as Me;
  expect(routeAccess(owner, 'billing', { tab: 'requests' })).toBe('allow');
  expect(routeAccess(admin, 'billing', { tab: 'requests' })).toBe('allow');
  expect(routeAccess(accountant, 'billing', { tab: 'requests' })).toBe('read');
  // المبيعات مش مكتوبة في الجدول: قرار مفتوح، مش «ممنوع».
  expect(routeAccess(sales, 'billing', { tab: 'requests' })).toBe('undecided');
  // القراءة بس = يفتح. وتاب الفواتير عادي لكل الأدوار.
  expect(canOpenRoute(accountant, 'billing', { tab: 'requests' })).toBe(true);
  expect(canOpenRoute(sales, 'billing', { tab: 'requests' })).toBe(false);
  expect(canOpenRoute(accountant, 'billing', {})).toBe(true);
});

it('every menu item points at a route that exists', () => {
  for (const section of SECTIONS) {
    for (const leaf of section.items.flatMap(itemPages)) {
      expect(leaf.route, 'بند منيو من غير مسار').toBeTruthy();
      expect(ROUTES.some((r) => r.key === leaf.route), 'مسار موجود: ' + leaf.route).toBe(true);
    }
  }
});

it('the bar and the big title are the same string, rendered from the same trail', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  const trail = resolveTrail('billing', { tab: 'requests' }, { deeper: { label: 'مراجعة طلبات الدفع' } });
  await act(async () => root.render(<><Breadcrumbs trail={trail} onNavigate={() => {}} /><ScreenTitle trail={trail} /></>));
  const crumbs = host.querySelector('.cp-crumbs')!;
  expect(crumbs.querySelector('[aria-current="page"]')?.textContent).toBe('مراجعة طلبات الدفع');
  expect(host.querySelector('h2')?.textContent).toBe('مراجعة طلبات الدفع');
  expect([...crumbs.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['الحسابات', 'فواتير الأسر']);
});

// م٤: الحالة بقت هوية مسار. مسودة الفاتورة مسار لوحده، والشريط بيقول انت بتعمل إيه.
it('صفحة إصدار الفاتورة ليها مسارين: إصدار جديد وتعديل مسودة، والاسم من الجدول', () => {
  expect(routeLabel('issueInvoice', {})).toBe('إصدار فاتورة');
  expect(routeLabel('issueInvoice', { draft: '01ARZ3NDEKTSV4RRFFQ69G5FB1' })).toBe('تعديل مسودة فاتورة');
  expect(routeLabel('issueInvoice', { draft: 'x' })).toBe('تعديل مسودة فاتورة');
  expect(routeLabel('issueInvoice', { status: 'paid' })).toBe('إصدار فاتورة');
  expect(resolveTrail('issueInvoice', { draft: 'abc' }).map((c) => c.label)).toEqual(['الحسابات', 'فواتير الأسر', 'تعديل مسودة فاتورة']);
  expect(resolveTrail('issueInvoice', {}).map((c) => c.label)).toEqual(['الحسابات', 'إصدار فاتورة']);
  const owner = { user: { id: 'u3', role: 'owner' }, permissions: ['billing.read'] } as unknown as Me;
  expect(routeAccess(owner, 'issueInvoice', { draft: 'abc' })).toBe('allow');
  expect(pageLabel('issueInvoice')).toBe('إصدار فاتورة');
});

// الشاشات اللي لسه بتكتب عنوانها بنفسها (م٣ هيشيلها). العدد مثبت: أي عنوان جديد مكتوب بالإيد بيفشّل التست.
it('مفيش شاشة بتكتب اسم صفحة كعنوان — اللي فاضل عناوينه اسم سجل أو حالة، ومثبّت بالسبب', () => {
  const rootDir = join(process.cwd(), 'src', 'modules');
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) { if (entry !== '__tests__') walk(full); continue; }
      if (!entry.endsWith('.tsx')) continue;
      const body = readFileSync(full, 'utf8');
      const hit = body.match(/PageHeader\s+title=(?:"([^"]*)"|\{([^}]*)\})/);
      if (hit) found.push(full.slice(rootDir.length + 1) + ' → ' + (hit[1] ?? hit[2]!.trim()));
    }
  };
  walk(rootDir);
  // م٣ (نهج أودو): اسم الصفحة في الشريط بس. الأربعة دول عنوانهم الكبير مش اسم صفحة:
  // - ProgressReportPage: اسم التقرير من الداتا (اسم الطفل + الشهر).
  // - Payroll بقى بياخد عنوانه من المسار (payrollOwn = «مرتباتي»)، فخرج من القايمة.
  // - IssueInvoice خرجت في م٤: المسودة بقت مسار لوحدها («تعديل مسودة فاتورة») والشريط هو اللي بيقولها.
  // - Tasks خرجت في م٤: القايمة/الإنشاء/التفاصيل مسارات، والشريط هو اللي بيقولهم.
  const allowed = new Set([
    'subscriptions/ui/ProgressReportPage.tsx',
  ]);
  // الرسالة بتقول اسم الشاشة والملف والنص — مش «فشل» بس.
  const unexpected = found.filter((f) => !allowed.has(f.split(' → ')[0]!));
  expect(unexpected, 'شاشات بقت بتكتب عنوان صفحة في الكود (المفروض الشريط بس): ' + unexpected.join(' | ')).toEqual([]);
  const missing = [...allowed].filter((f) => !found.some((x) => x.startsWith(f + ' → ')));
  expect(missing, 'شاشات كانت مثبتة إن عنوانها اسم سجل/حالة ومابقتش كذلك: ' + missing.join(' | ')).toEqual([]);
});
