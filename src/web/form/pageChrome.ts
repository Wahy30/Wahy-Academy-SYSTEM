import { useEffect, useSyncExternalStore, type RefObject } from 'react';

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

/**
 * الأغلفة الحقيقية بين جذر شاشة السجل و`main` بتتعلّم بـ`data-flush-fill` عشان الـCSS ياخد طولها
 * من الأب (بلا `100dvh`) من غير ما يستنتج الشجرة بـ`:has` على كل عنصر في الصفحة.
 * عدّاد لكل عنصر: أكتر من شاشة سجل ممكن تتعلّم نفس الغلاف وتتفك واحدة منهم.
 */
const fillCounts = new WeakMap<HTMLElement, number>();
function markFill(el: HTMLElement) {
  const n = (fillCounts.get(el) ?? 0) + 1;
  fillCounts.set(el, n);
  if (n === 1) el.setAttribute('data-flush-fill', '');
}
function unmarkFill(el: HTMLElement) {
  const n = (fillCounts.get(el) ?? 1) - 1;
  if (n > 0) { fillCounts.set(el, n); return; }
  fillCounts.delete(el);
  el.removeAttribute('data-flush-fill');
}

/** شاشة السجل بتمشي من جذرها لفوق لحد `main` وتعلّم كل غلاف في السكة. */
export function useMarkFlushFill(rootRef: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    const root = rootRef.current;
    if (!active || !root) return;
    const marked: HTMLElement[] = [];
    let node: HTMLElement | null = root.parentElement;
    while (node && node !== document.body && node.tagName !== 'MAIN') { marked.push(node); node = node.parentElement; }
    if (node && node.tagName === 'MAIN') marked.push(node);
    for (const el of marked) markFill(el);
    return () => { for (const el of marked) unmarkFill(el); };
  }, [rootRef, active]);
}

/** للاختبارات بس: تصفير العدّاد بين التستات. */
export function resetFlushChromeForTests() {
  flushCount = 0;
  emit();
}
