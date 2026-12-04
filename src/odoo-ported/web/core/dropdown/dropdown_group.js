// المصدر: odoo/odoo 20.0 — 5ba74248b5e7e83ab9eca1540bfe85349a164d42 — addons/web/static/src/core/dropdown/dropdown_group.js
// الترخيص: LGPL-3.0 (نفس رأس الملف الأصلي بالأسفل). شوف NOTICE.
import { Component, onWillDestroy, t, useProps, xml } from "@odoo/owl";
import { useSubEnv } from "@web/owl2/utils";

const GROUPS = new Map();

function getGroup(id) {
    if (!GROUPS.has(id)) {
        GROUPS.set(id, {
            group: new Set(),
            count: 0,
        });
    }
    GROUPS.get(id).count++;
    return GROUPS.get(id).group;
}

function removeGroup(id) {
    const groupData = GROUPS.get(id);
    groupData.count--;
    if (groupData.count <= 0) {
        GROUPS.delete(id);
    }
}

export const DROPDOWN_GROUP = Symbol("dropdownGroup");
export class DropdownGroup extends Component {
    static template = xml`<t t-call-slot="default"/>`;
    props = useProps({
        group: t.string().optional(),
        slots: t.object(),
    });

    setup() {
        if (this.props.group) {
            const group = getGroup(this.props.group);
            onWillDestroy(() => removeGroup(this.props.group));
            useSubEnv({ [DROPDOWN_GROUP]: group });
        } else {
            useSubEnv({ [DROPDOWN_GROUP]: new Set() });
        }
    }
}
