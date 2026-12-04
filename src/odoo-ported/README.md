# src/odoo-ported — كود أودو المنقول

كل ملف هنا منقول من odoo/odoo 20.0 (الكوميت 5ba74248b5e7e83ab9eca1540bfe85349a164d42) وتحت رأس الملف مصدره وترخيصه.
شوف `NOTICE` في جذر المستودع.

## navbar (منقول الآن)
الملفات: `webclient/navbar/navbar.{js,xml,scss,variables.scss}`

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
