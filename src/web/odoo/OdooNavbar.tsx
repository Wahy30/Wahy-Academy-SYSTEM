import { Component, useEffect, useRef, type ReactNode } from 'react';
import type { OdooMenuItem } from './menu-tree';
import { mountNavbar } from './navbar-island.js';

// غلاف React للجزيرة: بيحمّل أودو مرة واحدة ويمسح نفسه مع الأنماط (جزر مستقلة، مش جوّه شجرة React).
export function OdooNavbar({ menus, onSelect, isSmall }: { menus: OdooMenuItem[]; onSelect: (m: OdooMenuItem) => void; isSmall: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const select = useRef(onSelect);
  select.current = onSelect;
  useEffect(() => {
    if (!host.current) return;
    let destroy: (() => void) | undefined;
    let dead = false;
    mountNavbar(host.current, { menus, onSelect: (m: OdooMenuItem) => select.current(m), isSmall }).then((d: () => void) => {
      if (dead) d(); else destroy = d;
    });
    return () => { dead = true; destroy?.(); };
  }, [JSON.stringify(menus), isSmall]);
  return <div className="odoo-navbar-host" ref={host} />;
}

// حدّ خطأ حوالين الجزيرة: لو تحميل أودو فشل، الشريط القديم بيرجع زي ما هو والخطأ بيظهر في سطر واحد
export class OdooNavbarBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: unknown) { return { error: error instanceof Error ? error.message : String(error) }; }
  render() {
    if (this.state.error) return <><div className="odoo-navbar-error" role="alert">navbar: {this.state.error}</div>{this.props.fallback}</>;
    return this.props.children;
  }
}
