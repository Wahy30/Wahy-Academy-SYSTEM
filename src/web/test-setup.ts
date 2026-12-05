// إعداد مشترك لاختبارات الواجهة: jsdom مفيهوش matchMedia، وأي مكوّن بيقرأه بيكسر الاختبار كله.
// بنحط بديل بسيط بيرجّع matches=false (شاشة كبيرة) وأي مستمع بيتسجّل من غير ما يشتغل.
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as unknown as MediaQueryList;
}

// كاش الموارد بقى بيمنع إعادة الطلب داخل زمن الصلاحية (قرار الأداء)، فبيتسرّب بين الاختبارات:
// كل اختبار بيبدأ بكاش فاضي عشان بيانات اختبار ما تظهرش في اختبار تاني.
import { beforeEach as _beforeEach } from 'vitest';
import { clearResourceCache as _clearResourceCache } from './resource-cache';
_beforeEach(() => { _clearResourceCache(); });
