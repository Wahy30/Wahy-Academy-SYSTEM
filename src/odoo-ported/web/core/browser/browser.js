// المصدر: odoo/odoo 20.0 — 5ba74248b5e7e83ab9eca1540bfe85349a164d42 — addons/web/static/src/core/browser/browser.js
// الترخيص: LGPL-3.0 (نفس رأس الملف الأصلي بالأسفل). شوف NOTICE.
class MockStorage {
    get length() {
        return Object.keys(this).length;
    }

    /** @type {typeof Storage.prototype.clear} */
    clear() {
        for (const key in this) {
            delete this[key];
        }
    }

    /** @type {typeof Storage.prototype.getItem} */
    getItem(key) {
        key = String(key);
        return this[key] ?? null;
    }

    /** @type {typeof Storage.prototype.key} */
    key(index) {
        return Object.keys(this).at(index);
    }

    /** @type {typeof Storage.prototype.removeItem} */
    removeItem(key) {
        key = String(key);
        delete this[key];
        window.dispatchEvent(new StorageEvent("storage", { key, newValue: null }));
    }

    /** @type {typeof Storage.prototype.setItem} */
    setItem(key, value) {
        key = String(key);
        value = String(value);
        this[key] = value;
        window.dispatchEvent(new StorageEvent("storage", { key, newValue: value }));
    }
}

try {
    // Safari crashes in Private Browsing
    localStorage.setItem("__localStorage__", "true");
    localStorage.removeItem("__localStorage__");
} catch {
    window.localStorage = new MockStorage();
    window.sessionStorage = new MockStorage();
}

export const location = window.location;

/** @deprecated use 'window' directly */
export const browser = window;
