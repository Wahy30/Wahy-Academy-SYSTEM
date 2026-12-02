// عنوان الهاش هو مصدر الحقيقة للصفحة الحالية: الريفرش بيرجع لنفس الشاشة (طلب أحمد ١)،
// وBack/Forward بيتنقلوا جوه التطبيق بدل ما يخرجوا منه أو يوصلوا لشاشة الدخول (طلب أحمد ٣).
import { PAGES, type Page } from './access';

export type PageArgs = { tab?: string; status?: string };
export type RouteState = { page: Page; familyId?: string; args: PageArgs };
const KNOWN = new Set<string>(PAGES.map((p) => p.key));

/** صفحة غير معروفة أو هاش فاضي ← null (الشل بيرجع للرئيسية). مفيش أي redirect خارجي: الهاش same-origin بالطبيعة. */
export function parseHash(hash: string): RouteState | null {
  const h = hash.replace(/^#\/?/, '');
  if (!h) return null;
  const [pathPart, queryPart] = h.split('?');
  const segs = (pathPart ?? '').split('/').filter(Boolean);
  const page = segs[0] ?? '';
  if (!KNOWN.has(page)) return null;
  const args: PageArgs = {};
  const q = new URLSearchParams(queryPart ?? '');
  const tab = q.get('tab'), status = q.get('status');
  if (tab) args.tab = tab;
  if (status) args.status = status;
  const familyId = segs[1] ? decodeURIComponent(segs[1]) : undefined;
  return { page: page as Page, ...(familyId ? { familyId } : {}), args };
}

export function toHash(route: RouteState): string {
  let h = '#/' + route.page;
  if (route.familyId) h += '/' + encodeURIComponent(route.familyId);
  const q = new URLSearchParams();
  if (route.args.tab) q.set('tab', route.args.tab);
  if (route.args.status) q.set('status', route.args.status);
  const s = q.toString();
  return s ? h + '?' + s : h;
}
