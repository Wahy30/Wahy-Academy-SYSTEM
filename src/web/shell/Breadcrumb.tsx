// مسار الصفحة — كومبوننت واحد بيتركّب مرة واحدة في الشل، فكل صفحة مسجّلة بتعرضه (قرار 06/12/2026).
// المسار بيتبني من الرابط (route) مش من حالة محفوظة، فالريفرش بيرجّعه زي ما هو، والفلاتر بترجع مع الرابط.
import type { Page } from '../access';
import type { Me } from '../api';
import { toHash, type PageArgs, type RouteState } from '../hash-route';
import { canOpenPage } from '../access';
import { crumbTrail, filtersFrom } from './breadcrumb';

export function Breadcrumb({ me, route, onNavigate }: { me: Me; route: RouteState; onNavigate: (page: Page, args?: PageArgs) => void }) {
  const trail = crumbTrail(route);
  const here = trail[trail.length - 1];
  return <nav className="page-crumbs" aria-label="مسار الصفحة">
    {trail.slice(0, -1).map((crumb, i) => crumb.page && canOpenPage(me, crumb.page)
      // الرجوع بيحمل فلاتر الصفحة الحالية (نفس التاب/الحالة) — القايمة بترجع زي ما كانت
      ? <span key={crumb.label + i} className="crumb-step"><a href={toHash({ page: crumb.page, args: { ...crumb.args, ...filtersFrom(route.args) } })}
          onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); onNavigate(crumb.page!, { ...crumb.args, ...filtersFrom(route.args) }); }}>{crumb.label}</a>
        <span className="crumb-sep" aria-hidden="true">›</span></span>
      : <span key={crumb.label + i} className="crumb-step"><span>{crumb.label}</span><span className="crumb-sep" aria-hidden="true">›</span></span>)}
    <span className="crumb-here" aria-current="page">{here.label}</span>
  </nav>;
}
