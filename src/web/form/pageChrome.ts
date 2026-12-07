import { useEffect, useSyncExternalStore } from 'react';

/**
 * إطار الصفحة (page chrome) — الكومبوننت هو اللي بيقول إنه محتاج إطار "لازق" مش الشاشة.
 *
 * شاشة السجل (FormViewLayout بـ record) عايزة الفورم يلزق في شريط التحكم من غير بادينج main.
 * قبل كده form.css كان بيستنتج ده من الشجرة: `main:has(.wahy-form-view[data-record])`.
 * ده كان override على إطار الصفحة من ملف الشاشة. دلوقتي الكومبوننت بيسجّل احتياجه في ستور،
 * والشل بيرسم `data-chrome="flush"` على .content و main، والقواعد في styles.css مربوطة بالسمة دي.
 *
 * عدّاد مش بوليان: أكتر من شاشة سجل ممكن تتركب وتتفك في نفس الصفحة.
 */
let flushCount = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function isFlush() {
  return flushCount > 0;
}

/** الشل بيقرأ الحالة دي عشان يحط السمة. */
export function useFlushChrome() {
  return useSyncExternalStore(subscribe, isFlush, isFlush);
}

/** الكومبوننت بيعلن إنه محتاج الإطار اللازق طول ما هو مركّب. */
export function useDeclareFlushChrome(active: boolean) {
  useEffect(() => {
    if (!active) return;
    flushCount += 1;
    emit();
    return () => { flushCount -= 1; emit(); };
  }, [active]);
}

/** للاختبارات بس: تصفير العدّاد بين التستات. */
export function resetFlushChromeForTests() {
  flushCount = 0;
  emit();
}
