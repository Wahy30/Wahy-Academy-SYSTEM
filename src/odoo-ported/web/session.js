// المصدر: odoo/odoo 19.0 — 062900e876d1241f0f410d37ec090928e1d409ec — addons/web/static/src/session.js
// الترخيص: LGPL-3.0 (نفس رأس الملف الأصلي بالأسفل). شوف NOTICE.
export const session = odoo.__session_info__ || {};
delete odoo.__session_info__;
