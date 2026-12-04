// جزيرة أودو (Owl 2) — ملفنا: بيركّب مكوّن NavBar المنقول من أودو 19 جوه React.
// المكوّن نفسه من odoo/odoo 19.0 (LGPL-3.0) ومش بنعدّل فيه؛ اللي هنا هو طبقة التوصيل بس.
import { EventBus, mount } from '@odoo/owl';
import navbarXml from '../../odoo-ported/web/webclient/navbar/navbar.xml?raw';

const APP = { id: 'wahy', name: 'وحي أكاديمي', xmlid: 'wahy.root' };

// كود أودو بيقرأ `odoo.__session_info__` وقت التحميل، فلازم الجلوبال يتظبط قبل أي import لكوده،
// والـimport نفسه ديناميكي عشان يتحمّل بعد الجلوبال (باندل أودو في شنك لوحده).
export async function mountNavbar(target, { menus, onSelect, isSmall, session }) {
  globalThis.odoo = { ...(globalThis.odoo || {}), __session_info__: session || { uid: null, name: '', username: '', is_system: false } };
  const { NavBar } = await import('../../odoo-ported/web/webclient/navbar/navbar.js');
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
  // الجزيرة ممنوع تسقّط الشل: أي خطأ بيتكتب جوه الحاوية نفسها وبيظهر في الشكل بدل شاشة بيضاء
  try {
    const instance = mount(NavBar, target, { templates: navbarXml, env });
    return () => { try { instance.destroy(); } catch { /* خلاص */ } };
  } catch (error) {
    target.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'odoo-navbar-error';
    box.textContent = 'navbar: ' + (error && error.message ? error.message : String(error));
    target.appendChild(box);
    return () => {};
  }
}
