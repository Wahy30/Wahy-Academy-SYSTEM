// المصدر: odoo/odoo 20.0 — 5ba74248b5e7e83ab9eca1540bfe85349a164d42 — addons/web/static/src/core/errors/non_secure_context_error.js
// الترخيص: LGPL-3.0 (نفس رأس الملف الأصلي بالأسفل). شوف NOTICE.
import { useService } from "@web/core/utils/hooks";
import { registry } from "../registry";

const errorHandlerRegistry = registry.category("error_handlers");

export class NonSecureContextError extends Error {
    name = "NonSecureContextError";
}

/**
 * @param {OdooEnv} env
 * @param {UncaughError} _error
 * @param {Error} originalError
 * @returns {boolean}
 */
export function NonSecureContextErrorHandler(env, _error, originalError) {
    const notification = useService("notification");

    if (originalError instanceof NonSecureContextError) {
        notification.add(originalError.message, { type: "danger", sticky: true });
        return true;
    }
}

errorHandlerRegistry.add("NonSecureContextErrorHandler", NonSecureContextErrorHandler, {
    sequence: 98,
});
