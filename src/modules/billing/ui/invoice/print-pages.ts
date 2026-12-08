/**
 * تقسيم صورة الفاتورة على ورق A4 وقت الطباعة (عيب 6 ديسمبر: الصورة كانت أطول من الورقة فبتتقص من تحت وبتتكرر في صفحة تانية).
 * - لو الصورة قد الصفحة أو أقصر: صفحة واحدة بحجمها.
 * - لو أطول شوية (تتصغر لحد 80%): صفحة واحدة متصغرة، عشان الفاتورة العادية تفضل ورقة واحدة.
 * - لو أطول من كده: صفحات بالحجم الطبيعي، والقطع عند أقرب مكان آمن (بين البنود أو سطور الشروط والختام) قبل آخر الصفحة.
 * الرسم والحسابات مش هنا — دي بس أماكن القطع.
 */
/** عرض صورة الفاتورة بالبكسل (invoice-image.ts). */
export const INVOICE_IMAGE_WIDTH = 1080;
/** ارتفاع صفحة الطباعة ÷ عرضها: A4 = 297 × 210 مم، والصفحة في CSS 296 مم (ملي أمان عشان التقريب ميطلّعش صفحة فاضية). */
export const A4_RATIO = 296 / 210;
export const MIN_FIT_SCALE = 0.8;
export type PrintSlice = { top: number; height: number };
export type PrintPlan = { scale: number; pages: PrintSlice[] };

/** هامش أمان فوق وتحت (8 مم بعرض الصورة) عشان الطابعات اللي مبتطبعش لحد حافة الورقة متقصّش سطر. */
export const SAFE_MM = 8;
export const safePx = (width: number) => Math.round(width * SAFE_MM / 210);

export function planPrintPages(width: number, height: number, breaks: readonly number[], ratio = A4_RATIO, minScale = MIN_FIT_SCALE): PrintPlan {
  if (!(width > 0) || !(height > 0)) return { scale: 1, pages: [] };
  const pageH = Math.floor(width * ratio), safe = safePx(width);
  // الصفحة الأولى بتبدأ بالشريط الأخضر من حافة الورقة، فمحتاجة هامش تحت بس. الصفحات اللي بعدها هامش فوق وتحت.
  const first = pageH - safe, next = pageH - 2 * safe;
  if (height <= first) return { scale: 1, pages: [{ top: 0, height }] };
  if (height * minScale <= first) return { scale: first / height, pages: [{ top: 0, height }] };
  const points = [...new Set(breaks.filter(b => Number.isFinite(b) && b > 0 && b < height))].sort((a, b) => a - b);
  const pages: PrintSlice[] = [];
  let top = 0;
  for (let room = first; height - top > room; room = next) {
    const limit = top + room;
    // أبعد مكان آمن جوه الصفحة، بشرط يكون بعد نصها عشان الصفحة متطلعش شبه فاضية. مفيش؟ قطع عند آخر المساحة.
    let cut = 0;
    for (const b of points) if (b > top + room / 2 && b <= limit) cut = b;
    if (!cut) cut = limit;
    pages.push({ top, height: cut - top });
    top = cut;
  }
  pages.push({ top, height: height - top });
  return { scale: 1, pages };
}
