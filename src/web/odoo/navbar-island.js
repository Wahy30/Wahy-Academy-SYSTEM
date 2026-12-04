// جزيرة أودو (Owl 2) — ملفنا: بيركّب مكوّن NavBar المنقول من أودو 19 جوه React.
// المكوّن نفسه من odoo/odoo 19.0 (LGPL-3.0) ومش بنعدّل فيه؛ اللي هنا هو طبقة التوصيل بس.
import { EventBus, mount } from '@odoo/owl';
import navbarXml from '../../odoo-ported/web/webclient/navbar/navbar.xml?raw';
import { NavBar } from '../../odoo-ported/web/webclient/navbar/navbar.js';

const APP = { id: 'wahy', name: 'وحي أكاديمي', xmlid: 'wahy.root' };

export function mountNavbar(target, { menus, onSelect, isSmall }) {
  const bus = new EventBus();
  const app = { ...APP, childrenTree: menus };
  const menuService = {
    getApps: () => [app],
    getCurrentApp: () => app,
    getMenuAsTree: (id) => (id === app.id ? app : { id, childrenTree: [] }),
    getMenu: () => undefined,
    selectMenu: (menu) => { if (menu && menu.page) onSelect(menu); },
  };
  const env = {
    bus,
    debug: false,
    services: {
      menu: menuService,
      ui: { bus, isSmall: !!isSmall, size: isSmall ? 1 : 3, activeElement: null, block() {}, unblock() {} },
      action: { doAction: async () => {} },
      pwa: { isScopedApp: false, isSupported: false },
    },
  };
  const instance = mount(NavBar, target, { templates: navbarXml, env });
  return () => instance.destroy();
}
