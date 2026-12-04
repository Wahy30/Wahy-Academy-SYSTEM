// المصدر: odoo/odoo 20.0 — 5ba74248b5e7e83ab9eca1540bfe85349a164d42 — addons/web/static/src/core/utils/components.js
// الترخيص: LGPL-3.0 (نفس رأس الملف الأصلي بالأسفل). شوف NOTICE.
import { Component, onError, useProps, xml } from "@odoo/owl";

export class ErrorHandler extends Component {
    static template = xml`<t t-call-slot="default" />`;
    props = useProps(["onError", "slots"]);
    setup() {
        onError((error) => {
            this.props.onError(error);
        });
    }
}
