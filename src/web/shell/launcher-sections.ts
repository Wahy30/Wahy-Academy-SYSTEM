import { DEFAULT_SECTIONS, type LauncherSection } from '../AppLauncher';
import { canOpenPage } from '../access';
import type { Me } from '../api';
import { toHash } from '../hash-route';
import { SECTIONS, visibleItems, type SectionKey } from './sections';
import { resolveSectionTarget } from './last-page';

// الرئيسية (App Launcher): ست أيقونات بترتيب أحمد من DEFAULT_SECTIONS، مفلترة بالصلاحية، والداشبورد آخر واحدة.
// اختيار قسم بيفتح آخر صفحة صالحة للمستخدم فيه (بند 4 من مواصفة 5 ديسمبر)، مش صفحة ثابتة.
export const LAUNCHER_SECTION: Record<string, SectionKey> = { sales: 'sales', accounting: 'accounts', education: 'education', reports: 'reports', settings: 'settings', dashboard: 'dashboard' };
export const sectionByKey = (key: SectionKey) => SECTIONS.find(s => s.key === key) ?? SECTIONS[0]!;
export function launcherSections(me: Me): LauncherSection[] {
  return DEFAULT_SECTIONS.filter(s => {
    const key = LAUNCHER_SECTION[s.id];
    if (!key || s.id === 'dashboard') return true;
    const sec = sectionByKey(key);
    return canOpenPage(me, sec.home) || visibleItems(me, sec).length > 0;
  }).map(s => {
    // QA لوكال 6 ديسمبر: الـhref الثابت (#/settings، #/billing…) كان بيفتح «الصفحة مش متاحة لحسابك» لأدوار كتير —
    // سواء من فتح في تاب جديد أو من الضغط العادي (المتصفح بيكمّل للـhref بعد navigate). فالرابط نفسه بقى أول صفحة مسموحة في القسم.
    const key = LAUNCHER_SECTION[s.id];
    return key ? { ...s, href: toHash(resolveSectionTarget(me, me.user.id, sectionByKey(key))) } : s;
  });
}
