// المصدر: odoo/odoo 20.0 — 5ba74248b5e7e83ab9eca1540bfe85349a164d42 — addons/web/static/src/core/dropdown/_behaviours/dropdown_group_hook.js
// الترخيص: LGPL-3.0 (نفس رأس الملف الأصلي بالأسفل). شوف NOTICE.
import { useEffect } from "@odoo/owl";
import { DROPDOWN_GROUP } from "@web/core/dropdown/dropdown_group";
import { useEnv } from "@web/owl2/utils";

/**
 * @typedef {{
 *  isInGroup: boolean;
 *  readonly isOpen: boolean;
 * }} DropdownGroupState
 *
 * @typedef {(typeof import("../dropdown").dropdownProps)["state"]} DropdownState
 */

/**
 * Will add (and remove) a dropdown from a parent
 * DropdownGroup component, allowing it to know
 * if it's in a group and if the group is open.
 *
 * @param {DropdownState} state
 */
export function useDropdownGroup(state) {
    const env = useEnv();

    /** @type {DropdownGroupState} */
    const group = {
        isInGroup: DROPDOWN_GROUP in env,
        get isOpen() {
            return this.isInGroup && [...env[DROPDOWN_GROUP]].some((dropdown) => dropdown.isOpen);
        },
    };

    if (group.isInGroup) {
        useEffect(() => {
            env[DROPDOWN_GROUP].add(state);
            return () => env[DROPDOWN_GROUP].delete(state);
        });
    }

    return group;
}
