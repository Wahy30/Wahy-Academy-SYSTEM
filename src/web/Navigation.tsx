import { canOpenPage, PAGES, type Page } from './access';
import type { Me } from './api';
// Top-bar page list: every page the account may open, in PAGES order.
export function Navigation({ me, page, onNavigate }: { me: Me; page: Page; onNavigate: (page: Page) => void; onLogout?: () => void }) {
  return <nav aria-label="القائمة الرئيسية">{PAGES.filter(p => canOpenPage(me, p.key)).map(p => <button type="button" key={p.key} className={page === p.key ? 'active' : ''} aria-current={page === p.key ? 'page' : undefined} onClick={() => onNavigate(p.key)}>{p.label}</button>)}</nav>;
}
