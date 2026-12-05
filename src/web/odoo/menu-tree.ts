// طبقة بيانات المنيو — المكان الوحيد اللي بيتغيّر لما شجرة الأقسام تتغيّر.
// المكوّن (جزيرة أودو) مابيعرفش الشجرة دي من جوه: بياخدها props.
// سقف 6 منيو رئيسية (قرار أحمد 4 ديسمبر 2026).
import type { Page } from '../access';
import type { PageArgs } from '../hash-route';
import { SECTIONS } from '../shell/sections';

export type OdooMenuItem = { id: string; name: string; xmlid: string; page?: Page; args?: PageArgs; children?: OdooMenuItem[] };
export const MAX_TOP_MENUS = 6;

const item = (sectionKey: string, i: number, label: string, page: Page, args?: PageArgs): OdooMenuItem =>
  ({ id: `${sectionKey}.${i}`, name: label, xmlid: `wahy.${sectionKey}.${i}`, page, args });

/** الشجرة الافتراضية: الأقسام الستة الحالية، وكل قسم أبناؤه بنود القسم + إعداداته. */
export function defaultMenus(): OdooMenuItem[] {
  return SECTIONS.slice(0, MAX_TOP_MENUS).map((sec, s) => {
    const children: OdooMenuItem[] = sec.items.map((it, i) => item(sec.key, i, it.label, it.page, it.args));
    if (sec.settings) children.push(item(sec.key, children.length, sec.settings.label, sec.settings.page, sec.settings.args));
    return { id: sec.key, name: sec.label, xmlid: `wahy.${sec.key}`, page: sec.home, children };
  });
}
