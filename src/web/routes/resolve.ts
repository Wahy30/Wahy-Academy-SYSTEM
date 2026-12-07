import type { Page } from '../access';
import type { PageArgs } from '../hash-route';
import type { Crumb } from '../control-panel/types';
import { matchRoute, pageLabel, routeByKey, type Route } from '../routes';
import { SECTIONS } from '../shell/sections';

export type TrailOptions = {
  /** هل الحساب ده يقدر يفتح الصفحة دي؟ الشريط بيعرض بس اللي يقدر يفتحه. */
  canOpen?: (page?: Page) => boolean;
  /** اسم السجل من الشاشة (اسم أسرة، رقم فاتورة). داتا مش عنوان، ومابتتخزنش في الجدول. */
  deeper?: Crumb;
  /** مسار مخصص لشاشة أعمق من «صفحة + سجل» — مؤقت لحد م٤. */
  override?: Crumb[];
};

/**
 * شجرة المسار من الـroute نفسه: القسم ← الشاشة ← التاب ← السجل.
 * مصدر واحد للشريط والعنوان (آخر عنصر) — عشان مستحيل يتناقضوا.
 * مفيش نص مسار في أي شاشة: الشاشة بتدي اسم السجل بس (لو هي سجل).
 */
export function resolveTrail(page: Page, args: PageArgs = {}, opts: TrailOptions = {}): Crumb[] {
  if (opts.override) return opts.override;
  const allowed = opts.canOpen ?? (() => true);
  let def = matchRoute(page, args);

  // قاعدة السقوط: مسار مش معروف ← جذر المنيو + اسم السجل، مش شريط فاضي ومش اختفاء.
  if (!def) {
    const root = SECTIONS[0]!;
    const leaf: Crumb = opts.deeper ?? { label: pageLabel(page) || String(page) };
    return [...(allowed(root.home) ? [{ label: root.label, page: root.home }] : []), leaf];
  }

  // المرحلة دي: التاب لسه بتعلنه الشاشة كسجل (cfg.record). ساعتها الشريط بيقف على الشاشة الأم،
  // وأول ما الشاشة تبطّل تمرره (م٢) مسار التاب من الجدول بياخد مكانه بنفس الاسم.
  const target = opts.deeper && def.parent ? (routeByKey(def.parent) ?? def) : def;
  const chainOf = (r: Route): Route[] => {
    const out: Route[] = [];
    for (let c: Route | undefined = r; c; c = c.parent ? routeByKey(c.parent) : undefined) out.unshift(c);
    return out;
  };
  const chain = chainOf(target);
  const head = chain[0]!;
  const section = SECTIONS.find((s) => s.key === head.section) ?? SECTIONS[0]!;

  const trail: Crumb[] = [];
  if (allowed(section.home)) trail.push({ label: section.label, page: section.home });

  if (!opts.deeper) {
    // بدون سجل: القسم › ... › الشاشة، وآخر عنصر بياخد الفلاتر عشان يفضل هو.
    chain.slice(0, -1).forEach((r) => { if (allowed(r.page)) trail.push({ label: r.label, page: r.page, ...(r.args ? { args: r.args } : {}) }); });
    trail.push({ label: target.label, page: target.page, args });
    return trail;
  }

  // مع سجل: العنصر اللي قبله هو اللي بيوقف عليه الشريط، والسجل بيتحط تحته.
  // لو السجل ده تاب على نفس الشاشة، الشريط بيفضل على الشاشة بنفس فلاترها (زي الأول).
  // لو السجل صفحة تانية (قايمة › سجل)، عنصر القايمة بيتفحص بالصلاحية والتاب بياخد اسمه من الجدول.
  const samePage = target.page === page;
  chain.forEach((r, i) => {
    const isLeaf = i === chain.length - 1;
    if (isLeaf && samePage) { trail.push({ label: r.label, page: r.page, args }); return; }
    if (!allowed(r.page)) return;
    trail.push({ label: r.label, page: r.page, ...(r.args ? { args: r.args } : {}) });
  });
  trail.push(opts.deeper);
  return trail;
}

/** عنوان الشاشة = آخر عنصر في نفس المسار. */
export const trailTitle = (trail: Crumb[]): string => trail[trail.length - 1]?.label ?? '';
