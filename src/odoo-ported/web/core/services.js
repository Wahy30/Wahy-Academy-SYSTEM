// المصدر: odoo/odoo 20.0 — 5ba74248b5e7e83ab9eca1540bfe85349a164d42 — addons/web/static/src/core/services.js
// الترخيص: LGPL-3.0 (نفس رأس الملف الأصلي بالأسفل). شوف NOTICE.
import { Plugin, Resource, t } from "@odoo/owl";

/**
 * Main resources for global plugins (aka 'services').
 * All services registered here will be started by the framework
 */
export const services = new Resource({
    name: "services",
    validation: t.constructor(Plugin),
});
