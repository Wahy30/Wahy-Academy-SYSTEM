// مسار الصفحة (Breadcrumb) — التنقّل الوحيد بين الصفحات المفتوحة (قرار التصويت 06/12/2026: مسار بس، مفيش تابات ثابتة).
// المصدر الوحيد للشجرة هو src/web/shell/sections.ts، والمصدر الوحيد للعنوان هو الهاش (hash-route)،
// فالريفرش بيرجّع نفس المسار لأن المسار نفسه مبني من الرابط مش من حالة محفوظة في الذاكرة.
import { PAGES, type Page } from '../access';
import type { PageArgs, RouteState } from '../hash-route';
import { SECTIONS, type MenuItem, type Section } from './sections';

export type Crumb = { label: string; page?: Page; args?: PageArgs };
export const pageLabelOf = (page: Page): string => PAGES.find((p) => p.key === page)?.label ?? '';

/** البند اللي بيفتح الصفحة دي جوه القسم (وأبوه لو الصفحة جوه منيو بصب). */
function findItem(items: MenuItem[], page: Page, args: PageArgs, parent?: MenuItem): { parent?: MenuItem; item: MenuItem } | null {
  for (const item of items) {
    if (item.page === page && (item.args?.tab ?? '') === (args.tab ?? '')) return { parent, item };
    if (item.children) { const hit = findItem(item.children, page, args, item); if (hit) return hit; }
  }
  for (const item of items) if (item.page === page) return { parent, item }; // مطابقة بغض النظر عن التاب
  for (const item of items) { if (item.children) { const hit = findItem(item.children, page, {}, parent ?? item); if (hit) return hit; } }
  return null;
}
/** صفحات تفاصيل بتتبع صفحة قايمة معروفة (مش بنود منيو): مسارها = مسار القايمة + اسمها. */
const PARENT_PAGE: Partial<Record<Page, Page>> = { progressReport: 'progressReports', billingStatement: 'billing' };

/** مسار الصفحة الحالية: القسم ← الأب (لو موجود) ← الصفحة. صفحة مش في الشجرة = اسمها لوحدها. */
export function crumbTrail(route: RouteState): Crumb[] {
  const parent = PARENT_PAGE[route.page];
  if (parent) return [...crumbTrail({ page: parent, args: {} }).slice(0, -1), { label: pageLabelOf(parent), page: parent, args: {} }, { label: pageLabelOf(route.page) }];
  const section = SECTIONS.find((s) => s.home === route.page || findItem(s.items, route.page, route.args));
  const here = pageLabelOf(route.page);
  if (!section) return [{ label: here }];
  const trail: Crumb[] = [{ label: section.label, page: section.home, args: {} }];
  const hit = section.home === route.page ? null : findItem(section.items, route.page, route.args);
  if (hit?.parent?.page) trail.push({ label: hit.parent.label, page: hit.parent.page, args: hit.parent.args ?? {} });
  else if (hit?.parent) trail.push({ label: hit.parent.label });
  if (here !== section.label) trail.push({ label: here });
  return trail;
}

/** دمج فلاتر في أرجومنتس الصفحة — الرجوع للقايمة بيلاقي الفلاتر زي ما هي (قرار 06/12/2026). */
export function mergeArgs(args: PageArgs, patch: PageArgs): PageArgs {
  const out: PageArgs = { ...args };
  for (const key of Object.keys(patch) as (keyof PageArgs)[]) {
    const value = patch[key];
    if (value === undefined || value === '') delete out[key];
    else out[key] = value;
  }
  return out;
}
/** الفلاتر اللي بترجع مع رابط الصفحة: بس المفاتيح المعروفة، والقيم غير الفاضية. */
export const FILTER_KEYS = ['tab', 'status', 'basis', 'draft'] as const;
export function filtersFrom(args: PageArgs): PageArgs {
  const out: PageArgs = {};
  for (const key of FILTER_KEYS) { const v = args[key]; if (v) out[key] = v; }
  return out;
}
