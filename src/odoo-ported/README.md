# src/odoo-ported — كود أودو المنقول

كل ملف هنا منقول من odoo/odoo 19.0 (الكوميت 062900e876d1241f0f410d37ec090928e1d409ec) وتحت رأس الملف مصدره وترخيصه.
شوف `NOTICE` في جذر المستودع.

## navbar (منقول الآن — أودو 19)
الملفات: `web/webclient/navbar/navbar.{js,xml,scss,variables.scss}` + شجرة `web/core/**` (40 ملف، الـclosure الكامل لـnavbar.js).
الاعتمادية الخارجية الوحيدة: `@odoo/owl@2.8.3` (Owl 2 مستقر). أودو 19 بيستورد Owl 2 APIs (useState/useRef/useEffect/useExternalListener)، فمفيش حاجة لطبقة توافق.
الـtemplates بتتحوّل وقت التشغيل: `mount(NavBar, el, { templates: navbarXml })` — Owl 2 عنده مترجم QWeb جوه الـApp، فمفيش بلجن بناء ولا jsdom.

## سابقًا (20.0) — اتشال
الفرع 20.0 بقى Owl 3 (t/useOnChange) ومالوش إصدار مستقر على npm، فالقرار: 19.0 + Owl 2.8.3.

## خريطة الاعتماديات (مهمة قبل التشغيل)
navbar.js مش ملف مستقل. بيعتمد على الوحدات دي من `@web/core`:

- dropdown/dropdown, dropdown/dropdown_group, dropdown/dropdown_item
- registry
- transition
- utils/components, utils/hooks, utils/timing
- debug_mode_plugin, offline/offline_plugin
- owl2/utils

و`@odoo/owl` نفسها (Component, signal, proxy, usePlugin, useScope, useListener, useEffect...).

## control panel — الحاجز الحقيقي
`search/control_panel/control_panel.js` يعتمد على:
browser/browser, commands/command_hook, dropdown/dropdown, dropdown/dropdown_item,
hotkeys/hotkey_hook, l10n/translation, offline/offline_plugin, pager/pager, utils/hooks.

و`search/search_model.js` (المنطق الأساسي للبحث والفلاتر والتجميع) يعتمد على:
browser/router, context, debug_mode_plugin, domain, domain_selector/utils,
domain_selector_dialog/domain_selector_dialog, l10n/translation, network/rpc,
offline/offline_plugin, py_js/py, tree_editor/domain_from_tree, user,
utils/arrays, utils/hooks, utils/objects, utils/strings.

يعني نقل control panel «زي ما هو» = نقل قلب الـweb client في أودو
(منها مترجم تعبيرات Python py_js وطبقة الـdomain). ده مش ملفين، ده عشرات الملفات
وحجم باندل كبير. الخطة المقترحة: navbar على OWL كجزيرة، والـcontrol panel
سلوكه في React بمصطلحات أودو (نفس الترتيب والوظائف) لحد ما نقرر نقل النواة.
