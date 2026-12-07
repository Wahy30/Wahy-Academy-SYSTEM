import type { Me } from '../api';
import type { PageArgs, RouteState } from '../hash-route';
import { passesGate } from './perm';
import { ROUTES, type Page, type RouteKey, type RouteRow } from './table';

// قراءة جدول المسارات: من الرابط ← السطر، ومن السطر ← الرابط والصلاحية والمسار (breadcrumb) والعنوان والتابات.
// مفيش هنا أي نص — كل الأسماء من ROUTES.

const ALL: readonly RouteRow[] = ROUTES;
/** السطور اللي هي هويات (مش بنود منيو مؤقتة). */
export const IDENTITY_ROWS: readonly RouteRow[] = ALL.filter(r => !r.alias);
const BY_KEY = new Map<string, RouteRow>(ALL.map(r => [r.key, r]));
export const routeRow = (key: RouteKey | string): RouteRow => {
  const row = BY_KEY.get(key);
  if (!row) throw new Error('سطر مسار مش موجود في جدول المسارات: «' + key + '». المفاتيح المسموحة: ' + [...BY_KEY.keys()].join('، '));
  return row;
};
/** السطر الأساسي للصفحة (key = اسم الصفحة) — اسمه هو اسم الصفحة في أي مكان. */
export const pageRow = (page: Page): RouteRow => routeRow(page);

const recordKind = (route: RouteState): RouteRow['record'] | undefined =>
  route.args.draft ? 'draft' : route.familyId === 'new' ? 'new' : route.familyId ? 'id' : undefined;

/** الهوية الحالية: صفحة + تاب + نوع السجل. رابط بتاب أو سجل مش متعرّف ← null (الشريط بيقع على جذر القسم + اسم السجل). */
export function resolveRow(route: RouteState): RouteRow | null {
  const kind = recordKind(route);
  const base = BY_KEY.get(route.page);
  // من غير ?tab= الصفحة = تابها الافتراضي. لو للتاب الافتراضي سطر لوحده هو الهوية، وسطر الصفحة بيبقى «الأب» بتاعه بس.
  const tab = route.args.tab ?? (kind === undefined ? base?.defaultTab : undefined);
  const rows = IDENTITY_ROWS.filter(r => r.page === route.page && r.record === kind);
  return rows.find(r => r.tab === tab) ?? (tab === undefined || tab === base?.defaultTab ? rows.find(r => !r.tab) : undefined) ?? null;
}

/** السطر ← الرابط (للمنيو والتابات و«رجوع» للأب). id بيتحط مكان :id، وdraft مكان :draft. */
export function routeOf(row: RouteRow, ids: { id?: string; draft?: string } = {}): RouteState {
  const target = row.alias ? routeRow(row.alias) : row;
  const args: PageArgs = {};
  if (target.tab) args.tab = target.tab;
  if (target.record === 'draft' && ids.draft) args.draft = ids.draft;
  const familyId = target.record === 'new' ? 'new' : target.record ? ids.id : undefined;
  return { page: target.page as Page, ...(familyId ? { familyId } : {}), args };
}

/** السلسلة من الجذر لحد السطر (الأب الأول). */
export function chainOf(row: RouteRow): RouteRow[] {
  const out: RouteRow[] = [];
  for (let r: RouteRow | undefined = row, guard = 0; r && guard < 10; r = r.parent ? routeRow(r.parent) : undefined, guard++) out.unshift(r);
  return out;
}

/** صلاحية السطر = بوابة الصفحة + بوابة السطر وكل أب فوقه. نفس البوابة اللي الشل بيمنع بيها الريندر. */
export function canOpenRow(me: Me, row: RouteRow, canOpenPage: (me: Me, page: Page) => boolean): boolean {
  return chainOf(row.alias ? routeRow(row.alias) : row).every(r => canOpenPage(me, r.page as Page) && passesGate(me, r.permission));
}

/** تابات الصفحة (السطور اللي تابها جوه الصفحة نفسها، بالترتيب) المسموحة للحساب. */
export function tabRows(me: Me, page: Page, canOpenPage: (me: Me, page: Page) => boolean): RouteRow[] {
  return IDENTITY_ROWS.filter(r => r.page === page && r.tab && !r.record && r.parent === page && canOpenRow(me, r, canOpenPage));
}
/** التاب الفعّال: تاب الرابط لو مسموح، وإلا تاب الصفحة الافتراضي، وإلا أول تاب مسموح. */
export function activeTab(me: Me, route: RouteState, canOpenPage: (me: Me, page: Page) => boolean): string | undefined {
  const tabs = tabRows(me, route.page, canOpenPage).map(r => r.tab!);
  const def = pageRow(route.page).defaultTab;
  if (route.args.tab && tabs.includes(route.args.tab)) return route.args.tab;
  if (def && tabs.includes(def)) return def;
  return tabs[0] ?? def;
}
