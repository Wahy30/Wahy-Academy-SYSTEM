// جزيرة أودو (Owl 2) — ملفنا: بيركّب مكوّن NavBar المنقول من أودو 19 جوه React.
// المكوّن نفسه من odoo/odoo 19.0 (LGPL-3.0) ومش بنعدّل فيه؛ اللي هنا هو طبقة التوصيل بس.
// الستايل بييجي مع نفس الشنك: مش بيتحمّل غير لما الجزيرة تتحمّل
import '../../odoo-ported/odoo-base.scss';
import { EventBus, mount } from '@odoo/owl';
import { inlineTemplates } from '../../odoo-ported/inline-templates.js';
import navbarTpl from '../../odoo-ported/web/webclient/navbar/navbar.xml';
import dropdownItemTpl from '../../odoo-ported/web/core/dropdown/dropdown_item.xml';
import accordionItemTpl from '../../odoo-ported/web/core/dropdown/accordion_item.xml';
import blockUiTpl from '../../odoo-ported/web/core/ui/block_ui.xml';

// القوالب متجمّعة وقت البناء (بلجن odooQweb في vite.config.ts) — مفيش eval وقت التشغيل.
const xmlTemplates = { ...navbarTpl, ...dropdownItemTpl, ...accordionItemTpl, ...blockUiTpl };

const APP = { id: 'wahy', name: 'وحي أكاديمي', xmlid: 'wahy.root' };

// كود أودو بيقرأ `odoo.__session_info__` وقت التحميل، فلازم الجلوبال يتظبط قبل أي import لكوده،
// والـimport نفسه ديناميكي عشان يتحمّل بعد الجلوبال (باندل أودو في شنك لوحده).
export async function mountNavbar(target, { menus, onSelect, isSmall, session }) {
  globalThis.odoo = { ...(globalThis.odoo || {}), __session_info__: session || { uid: null, name: '', username: '', is_system: false } };
  const { NavBar } = await import('../../odoo-ported/web/webclient/navbar/navbar.js');
  const bus = new EventBus();
  // أودو بتقرا childrenTree مش children — بنحوّل الشجرة عند التركيب ونسيب ملف menus.ts زي ما هو
  const toTree = (items) => (items || []).map(({ children, ...rest }) => ({ ...rest, childrenTree: toTree(children) }));
  const app = { ...APP, childrenTree: toTree(menus) };
  const menuService = {
    getApps: () => [app],
    getCurrentApp: () => app,
    getMenuAsTree: (id) => (id === app.id ? app : { id, childrenTree: [] }),
    getMenu: () => undefined,
    selectMenu: (menu) => { if (menu && menu.page) onSelect(menu); },
  };
  // أي خدمة أودو تانية (hotkey, popover, notification, dialog…) بتترجع كائن فاضي بدل ما ترمي
  // «Service X is not available» وتوقف الرسم كله.
  const stub = (name) => new Proxy(function () {}, {
    get(target, prop) { return prop in target ? target[prop] : stub(name + '.' + String(prop)); },
  });
  const base = {
      menu: menuService,
      ui: { bus, isSmall: !!isSmall, size: isSmall ? 1 : 3, activeElement: null, block() {}, unblock() {} },
      action: { doAction: async () => {} },
      pwa: { isScopedApp: false, isSupported: false },
  };
  const services = new Proxy(base, { has: () => true, get: (target, prop) => (prop in target ? target[prop] : stub(String(prop))) });
  const env = { bus, debug: false, services };
  // الجزيرة ممنوع تسقّط الشل: أي خطأ بيتكتب جوه الحاوية نفسها وبيظهر في الشكل بدل شاشة بيضاء
  try {
    globalThis.__wahyOwl = { mount, NavBar, env, xml: { ...inlineTemplates, ...xmlTemplates } };
    const instance = await mount(NavBar, target, { templates: { ...inlineTemplates, ...xmlTemplates }, env });
    return () => { try { instance.destroy(); } catch { /* خلاص */ } };
  } catch (error) {
    globalThis.__wahyOwlError = error && (error.stack || error.message);
    target.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'odoo-navbar-error';
    box.textContent = 'navbar: ' + (error && error.message ? error.message : String(error));
    target.appendChild(box);
    return () => {};
  }
}
