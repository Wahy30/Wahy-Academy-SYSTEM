import { ActionButton } from './ui/actions/ActionButton';
import { Fragment } from 'react';
import type { Page } from './access';
import type { PageArgs } from './hash-route';
import type { Crumb } from './control-panel/types';
import { controlPanelLabels as text } from './labels';

// شريط المسار: مكوّن عرض بس. ما بيعرفش الشجرة ولا الأسماء — بياخد مسار جاهز من resolveTrail.
// كل جزء قبل الأخير لينك، والأخير هو الصفحة الحالية (مش لينك). بيشتغل لوحده أو جوّه شريط التحكم.
export function Breadcrumbs({ trail, onNavigate }: { trail: Crumb[]; onNavigate: (page: Page, args?: PageArgs) => void }) {
  return <nav className="cp-crumbs" aria-label={text.breadcrumbs}>
    {trail.map((c, i) => i === trail.length - 1
      ? <span className="topbar-title" key={'c' + i} aria-current="page"><strong>{c.label}</strong></span>
      : <Fragment key={'c' + i}><ActionButton shape="legacy" reasonVisible={false} className="cp-crumb" onClick={() => c.page && onNavigate(c.page, c.args)} label={<>{c.label}</>} /><span className="cp-sep" aria-hidden="true">›</span></Fragment>)}
  </nav>;
}
