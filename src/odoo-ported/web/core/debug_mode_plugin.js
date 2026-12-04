// المصدر: odoo/odoo 20.0 — 5ba74248b5e7e83ab9eca1540bfe85349a164d42 — addons/web/static/src/core/debug_mode_plugin.js
// الترخيص: LGPL-3.0 (نفس رأس الملف الأصلي بالأسفل). شوف NOTICE.
import { Plugin } from "@odoo/owl";
import { services } from "@web/core/services";

export class DebugModePlugin extends Plugin {
    /**
     * @param {string} [mode]
     */
    isActive(mode) {
        const activeMode = this.toString();
        return Boolean(activeMode) && (!mode || activeMode.includes(mode));
    }

    toList() {
        const str = this.toString();
        if (!str) {
            return [];
        }
        return str.split(",");
    }

    toString() {
        return odoo.debug || "";
    }
}
services.add(DebugModePlugin);
