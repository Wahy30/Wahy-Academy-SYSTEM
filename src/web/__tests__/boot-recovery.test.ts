import { describe, expect, it } from 'vitest';
import { BOOT_GRACE_MS, MAX_TRIES, bootWatchdog, chunkError, handleChunkFailure, STALE_TEXT, REFRESH_LABEL, STALE_KEY } from '../boot-recovery';

// البيئة الوهمية: بترصد الريلود والبانر بدل ما تعملهم بجد، وبتشيل العدّاد في الذاكرة.
function env(opts: { rootEmpty?: boolean; start?: number } = {}) {
  let tries = opts.start ?? 0;
  const calls = { reload: 0, banner: 0 };
  return {
    calls,
    get tries() { return tries; },
    e: {
      reload: () => { calls.reload++; },
      tries: { get: () => tries, set: (n: number) => { tries = n; }, clear: () => { tries = 0; } },
      banner: () => { calls.banner++; },
      rootEmpty: () => opts.rootEmpty ?? true,
      after: (fn: () => void) => { fn(); },
    },
  };
}

describe('حارس الشنك', () => {
  it('أول فشل بيعمل ريلود واحد ومش بيطلع بانر', () => {
    const v = env();
    expect(handleChunkFailure(v.e)).toBe('reload');
    expect(v.calls).toEqual({ reload: 1, banner: 0 });
  });

  it('تاني فشل بيعرض البانر وبيصفّر العدّاد عشان مايبقاش لوب', () => {
    const v = env({ start: 1 });
    expect(handleChunkFailure(v.e)).toBe('banner');
    expect(v.calls).toEqual({ reload: 0, banner: 1 });
    expect(v.tries).toBe(0);
  });

  it('بيعرف رسايل فشل التحميل اللي المتصفحات بتطلعها فعلاً', () => {
    for (const m of [
      'Failed to fetch dynamically imported module: https://x/assets/a.js',
      'Importing a module script failed.',
      'ChunkLoadError: Loading chunk 12 failed',
      'TypeError: Failed to fetch',
    ]) expect(chunkError(m)).toBe(true);
    for (const m of ['Cannot read properties of undefined', 'Validation failed', '']) expect(chunkError(m)).toBe(false);
  });
});

describe('حارس الإقلاع', () => {
  it('إقلاع ناجح بيمسح العدّاد ومش بيعمل حاجة', () => {
    const v = env({ rootEmpty: false, start: 1 });
    bootWatchdog(v.e);
    expect(v.calls).toEqual({ reload: 0, banner: 0 });
    expect(v.tries).toBe(0);
  });

  it('صفحة فاضية بعد المهلة: محاولة تانية واحدة', () => {
    const v = env({ rootEmpty: true, start: 1 });
    bootWatchdog(v.e);
    expect(v.calls).toEqual({ reload: 1, banner: 0 });
    expect(v.tries).toBe(2);
  });

  it('بعد استهلاك المحاولات بيقول للمستخدم بدل ما يفضل فاضي', () => {
    const v = env({ rootEmpty: true, start: MAX_TRIES });
    bootWatchdog(v.e);
    expect(v.calls).toEqual({ reload: 0, banner: 1 });
    expect(v.tries).toBe(0);
  });

  it('المهلة ثانيتين والحد الأقصى محاولتين والنص صح في الحالتين', () => {
    expect(BOOT_GRACE_MS).toBe(2000);
    expect(MAX_TRIES).toBe(2);
    expect(STALE_KEY).toBe('wahy:chunk-reload');
    expect(STALE_TEXT).toBe('الصفحة ما حملتش. اضغط تحديث، ولو المشكلة كملت كلّم الدعم.');
    expect(REFRESH_LABEL).toBe('تحديث الصفحة');
  });
});
