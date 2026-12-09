/**
 * النط لخانة عندها خطأ: فوكس + سكرول + إبراز مؤقت.
 *
 * القاعدة اللي الملف ده بيحققها (أحمد، ٨ ديسمبر ٢٠٢٦): الموظف مايبقاش مضطر ينزل أو يطلع في الصفحة
 * عشان يشوف رسالة الخطأ. الخانة الغلط بتيجي قدامه، وبتفضل باينة لحظة كده عشان عينه تلقطها.
 *
 * الـsticky header: الإزاحة مش رقم مكتوب هنا. النظام عنده `--shell-bar-h` (شريط التطبيق) و`--cp-h`
 * (شريط التحكم)، والـCSS بيستخدمهم في `scroll-padding-top` و`scroll-margin-block-start`،
 * فالسكرول بيحترمهم. السطر اللي تحت شبكة أمان للحالة اللي المتصفح مايحترمهاش (حاوية تمرير جوه الشاشة).
 */
export const FIELD_HIGHLIGHT_ATTRIBUTE = 'data-wahy-field-highlight';

/** مدة الإبراز الافتراضية — نفس مدة الأنيميشن في `form.css`. */
export const FIELD_HIGHLIGHT_MS = 1600;

/** مسافة بين الشريط الثابت والخانة بعد ما تتنط لها. */
const STICKY_GAP = 8;

const FOCUSABLE = 'input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

export type FocusFieldOptions = {
  /** مدة الإبراز بالملي ثانية. صفر = من غير إبراز. */
  highlightMs?: number;
  /** سلوك السكرول — الافتراضي بيحترم إعداد «تقليل الحركة» في الجهاز. */
  behavior?: ScrollBehavior;
};

const highlightTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

/** إعداد الجهاز: اللي طالب حركة أقل بيوصله سكرول فوري، مش ناعم. */
function preferredBehavior(): ScrollBehavior {
  if (typeof window === 'undefined') return 'auto';
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

/** ارتفاع الشرائط الثابتة اللي فوق المحتوى، من توكنز النظام نفسها. */
function stickyChromeHeight(): number {
  if (typeof getComputedStyle !== 'function') return 0;
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string): number => Number.parseFloat(styles.getPropertyValue(name)) || 0;
  return read('--shell-bar-h') + read('--cp-h');
}

/** الخانة اللي بتاخد الفوكس جوه عنصر: العنصر نفسه لو قابل للفوكس، وإلا أول عنصر جواه. */
function focusTarget(element: HTMLElement): HTMLElement {
  if (element.matches(FOCUSABLE)) return element;
  const inside = element.querySelector<HTMLElement>(FOCUSABLE);
  if (inside) return inside;
  // حاوية مفيهاش عنصر قابل للفوكس (مجموعة راديوهات معطّلة مثلًا): بنخليها هي هدف الفوكس
  // بدل ما الفوكس يفضل مكانه ومايحصلش حاجة.
  element.setAttribute('tabindex', '-1');
  return element;
}

/** تنزيل العنصر في الشاشة من غير ما يختفي تحت شريط ثابت. */
export function revealElement(element: HTMLElement, behavior: ScrollBehavior = preferredBehavior()): void {
  element.scrollIntoView?.({ block: 'nearest', behavior });
  const offset = stickyChromeHeight();
  const rect = element.getBoundingClientRect();
  // `rect.height > 0` بيستثني بيئات مالهاش تخطيط حقيقي (jsdom) وبيخلي الحساب للمتصفح بس.
  if (offset > 0 && rect.height > 0 && rect.top < offset) {
    window.scrollBy?.({ top: rect.top - offset - STICKY_GAP, behavior });
  }
}

function highlight(element: HTMLElement, duration: number): void {
  if (duration <= 0) return;
  element.setAttribute(FIELD_HIGHLIGHT_ATTRIBUTE, '');
  const running = highlightTimers.get(element);
  if (running) clearTimeout(running);
  highlightTimers.set(element, setTimeout(() => {
    element.removeAttribute(FIELD_HIGHLIGHT_ATTRIBUTE);
    highlightTimers.delete(element);
  }, duration));
}

function resolveElement(target: string | HTMLElement | null | undefined): HTMLElement | null {
  if (!target) return null;
  if (typeof target !== 'string') return target;
  const byId = document.getElementById(target);
  if (byId) return byId;
  // شبكة أمان: الشاشات القديمة بتبني المعرّفات بنفسها، وبعض الحقول معرّفة بالاسم بس.
  return document.querySelector<HTMLElement>(`[name="${target}"]`);
}

/**
 * فوكس + سكرول + إبراز مؤقت لخانة.
 * `target` معرّف DOM (أو العنصر نفسه). بيرجّع العنصر اللي اتظبط، أو `null` لو مش موجود.
 */
export function focusField(target: string | HTMLElement | null | undefined, options: FocusFieldOptions = {}): HTMLElement | null {
  const element = resolveElement(target);
  if (!element) return null;
  const behavior = options.behavior ?? preferredBehavior();
  focusTarget(element).focus({ preventScroll: true });
  revealElement(element, behavior);
  highlight(element, options.highlightMs ?? FIELD_HIGHLIGHT_MS);
  return element;
}
