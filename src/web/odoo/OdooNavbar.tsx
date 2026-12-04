import { useEffect, useRef } from 'react';
import type { OdooMenuItem } from './menu-tree';
import { mountNavbar } from './navbar-island.js';

// غلاف React للجزيرة: بيحمّل أودو مرة واحدة ويمسح نفسه مع الأنماط (جزر مستقلة، مش جوّه شجرة React).
export function OdooNavbar({ menus, onSelect, isSmall }: { menus: OdooMenuItem[]; onSelect: (m: OdooMenuItem) => void; isSmall: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const select = useRef(onSelect);
  select.current = onSelect;
  useEffect(() => {
    if (!host.current) return;
    const destroy = mountNavbar(host.current, { menus, onSelect: (m: OdooMenuItem) => select.current(m), isSmall });
    return destroy;
  }, [JSON.stringify(menus), isSmall]);
  return <div className="odoo-navbar-host" ref={host} />;
}
