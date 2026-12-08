// بناء قديم في تاب مفتوح (٨ ديسمبر ٢٠٢٦): النشر بيبدّل أسماء الـchunks، فأي تاب شغّال على الـentry القديم
// بيضرب `Failed to fetch dynamically imported module` أول ما يفتح شاشة اتغيّر ملفها. الحارس هنا مصدر واحد
// للسلوك ده: main.tsx بيوصّل المستمعين، وApp.tsx (ErrorBoundary) بينادي نفس الدالة من مسار الرندر،
// فمفيش منطق مكرر في مكانين.
//
// ليه محتاجين حارس إقلاع مش بس ريلود: بعد الريلود الأول الصفحة ممكن تفضل فاضية (النشر لسه بينشر، أو النت
// واقع). في الحالة دي مفيش أي خطأ بيترمي، فمفيش حاجة بتشغّل البانر — والمستخدم بيقعد على شاشة بيضا للأبد.
// فبنعدّ محاولتين، وبعدهم بنقول للمستخدم الحقيقة بدل ما نسيبه.
export const STALE_KEY = 'wahy:chunk-reload';
/** النص مقصود إنه صح في الحالتين: نشر بدّل الملفات، أو نت المستخدم مش واصل. */
export const STALE_TEXT = 'الصفحة ما حملتش. اضغط تحديث، ولو المشكلة كملت كلّم الدعم.';
export const REFRESH_LABEL = 'تحديث الصفحة';
/** مهلة الإقلاع: التطبيق بيرسم الشل في أقل من ثانية عادةً؛ ٢ ثانية بتدّي فرصة للنشر البطيء قبل محاولة تانية. */
export const BOOT_GRACE_MS = 2000;
/** أقصى عدد محاولات إعادة تحميل قبل ما نقول للمستخدم. */
export const MAX_TRIES = 2;

/** أخطاء تحميل الـchunk: نفس الأشكال اللي بتطلع من Vite ومن المتصفحات المختلفة. */
export const chunkError = (message: string) => /dynamically imported module|Importing a module script failed|ChunkLoadError|Failed to fetch/i.test(message);

export type StaleEnv = {
  /** إعادة تحميل الصفحة — بنمرّرها عشان التست ما يعملش reload حقيقي. */
  reload: () => void;
  /** عدّاد المحاولات في الجلسة. */
  tries: { get: () => number; set: (n: number) => void; clear: () => void };
  /** عرض البانر. */
  banner: () => void;
};

/**
 * فشل تحميل chunk: أول مرة ريلود، وتاني مرة البانر. المفتاح بيتشال مع البانر عشان
 * لو المستخدم ضغط «تحديث» والمشكلة كملت ما يفضلش في لوب.
 */
export function handleChunkFailure(env: StaleEnv): 'reload' | 'banner' {
  const tries = env.tries.get();
  if (tries < 1) { env.tries.set(1); env.reload(); return 'reload'; }
  env.tries.clear();
  env.banner();
  return 'banner';
}

/**
 * حارس الإقلاع: بعد الريلود، لو الشجرة لسه فاضية بعد `BOOT_GRACE_MS` بنحاول تاني مرة واحدة،
 * وبعدها بنعرض البانر. الإقلاع اللي نجح بيمسح العدّاد عشان المحاولة الجاية تبقى من الأول.
 */
export function bootWatchdog(env: StaleEnv & { rootEmpty: () => boolean; after?: (fn: () => void, ms: number) => void }): void {
  const after = env.after ?? ((fn, ms) => { setTimeout(fn, ms); });
  after(() => {
    if (!env.rootEmpty()) { env.tries.clear(); return; }
    if (env.tries.get() < MAX_TRIES) { env.tries.set(env.tries.get() + 1); env.reload(); return; }
    env.tries.clear();
    env.banner();
  }, BOOT_GRACE_MS);
}

/** البانر: نص واحد + زرار تحديث. مبنمرّرش عليه `location` عشان يفضل قابل للاختبار. */
export function renderStaleBanner(doc: Document, onRefresh: () => void): void {
  if (doc.getElementById('stale-banner')) return;
  const el = doc.createElement('div');
  el.id = 'stale-banner';
  el.setAttribute('role', 'alert');
  el.className = 'stale-banner';
  el.textContent = STALE_TEXT;
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.textContent = REFRESH_LABEL;
  btn.onclick = onRefresh;
  el.append(' ', btn);
  doc.body.append(el);
}

/**
 * التوصيل الحقيقي في المتصفح: مكان واحد يبني البيئة من `sessionStorage` و`location`،
 * فـmain.tsx وErrorBoundary بينادوا نفس الدالة بدل ما كل واحد يبني نسخته.
 */
export function sessionEnv(): StaleEnv {
  return {
    reload: () => location.reload(),
    tries: {
      get: () => Number(sessionStorage.getItem(STALE_KEY) || 0) || 0,
      set: (n: number) => sessionStorage.setItem(STALE_KEY, String(n)),
      clear: () => sessionStorage.removeItem(STALE_KEY),
    },
    banner: () => renderStaleBanner(document, () => { sessionStorage.removeItem(STALE_KEY); location.reload(); }),
  };
}
