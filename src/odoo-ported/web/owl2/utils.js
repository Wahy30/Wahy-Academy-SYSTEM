// المصدر: odoo/odoo 20.0 — 5ba74248b5e7e83ab9eca1540bfe85349a164d42 — addons/web/static/src/owl2/utils.js
// الترخيص: LGPL-3.0 (نفس رأس الملف الأصلي بالأسفل). شوف NOTICE.
// @ts-ignore
const owl = globalThis.owl;

/**
 * @param {any} component
 * @param {boolean} [deep]
 * @deprecated use Owl reactivity {@link https://github.com/odoo/owl/blob/master/doc/v3/owl/reference/reactivity.md}
 */
export function render(component, deep = false) {
    component.__owl__.render(deep);
}

export const onWillRender = owl.onWillRender;
export const useLayoutEffect = owl.useLayoutEffect;
export const useEnv = owl.useEnv;
export const useSubEnv = owl.useSubEnv;
