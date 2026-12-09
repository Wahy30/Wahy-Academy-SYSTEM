// Calendar dates and instants are different; never use the browser's local zone implicitly.
import { CAIRO_TZ, cairoToday, zonedToUtc } from '../shared/time';
export { CAIRO_TZ };
export const todayInCairo = (now = new Date()) => cairoToday(now);
const isInstant = (value: string): boolean => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
/** fallback: ما يتعرض لما القيمة مش موجودة فعلًا (الافتراضي «غير متاح»)؛ قيمة موجودة ما بتتبدلش أبدًا. */
export function formatInstant(value: string | null | undefined, tz = CAIRO_TZ, fallback = 'مش متاح'): string {
  if (!value || !isInstant(value)) return fallback;
  try { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: tz, dateStyle: 'long', timeStyle: 'short' }).format(new Date(value)); }
  catch { return fallback; }
}
/** نسخة مضغوطة للجداول: يوم وشهر + ساعة، في سطر واحد (طلب الأب 4 Dec: صف الأسر تحت 90px). */
export function formatInstantShort(value: string | null | undefined, tz = CAIRO_TZ, fallback = 'مش متاح'): string {
  if (!value || !isInstant(value)) return fallback;
  try { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: tz, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(value)); }
  catch { return fallback; }
}
/**
 * قرار أحمد ٩ ديسمبر ٢٠٢٦: القيمة الغايبة غير القيمة المكسورة.
 * الغايبة → fallback بتاع الشاشة. الموجودة ومش تاريخ صحيح → «تاريخ غير صحيح»، عشان عيب الداتا يبان
 * وميتدفنش ورا خانة فاضية، والموظف ماياخدش قرار على رقم ناقص وهو فاكره مش مسجل.
 */
export const INVALID_DATE_TEXT = 'تاريخ غير صحيح';
export function formatDate(value: string | null | undefined, fallback = ''): string {
  if (!value) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return INVALID_DATE_TEXT;
  const date = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return INVALID_DATE_TEXT;
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'UTC', dateStyle: 'long' }).format(date);
}
/**
 * قاعدة أحمد 7 ديسمبر 2026 — النوع في الكود هو اللي يقول الشكل، مش الشاشة:
 * • **تاريخ عمل** (`paid_at`، `due_date`، `start_date`، `period_*`): يوم بس، **مفيش ساعة خالص** — تعدّي من هنا.
 * • **لحظة** (`created_at`، `updated_at`، وقت الترحيل): اليوم + الساعة — تعدّي من `formatInstant`.
 * ممنوع `formatInstant` على تاريخ عمل: «ساعة غلط أسوأ من مفيش ساعة» (عيب QA: دفعة اتسجلت ٣:٤٥ م ظهرت «١٢:٠٠ ص»).
 * الدالة بتقبل تاريخ محفوظ كلحظة (منتصف ليل القاهرة 22:00Z أو منتصف ليل UTC) وبتعرض اليوم بس.
 */
export function formatBusinessDate(value: string | null | undefined, fallback = ''): string {
  if (!value) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDate(value, fallback);
  if (!isInstant(value)) return INVALID_DATE_TEXT;
  return formatDate(cairoDay(value), fallback);
}
/** يوم القاهرة (YYYY-MM-DD) من لحظة UTC — أي عرض لتاريخ دفعة/حركة لازم يعدّي من هنا، مش `slice(0, 10)`. */
export function cairoDay(value: string | null | undefined): string {
  if (!value || !isInstant(value)) return '';
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? '';
  return part('year') + '-' + part('month') + '-' + part('day');
}
export function cairoDateTimeInput(value: string): string {
  if (!isInstant(value)) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: CAIRO_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? '';
  return part('year') + '-' + part('month') + '-' + part('day') + 'T' + part('hour') + ':' + part('minute');
}
/** تاريخ القاهرة (YYYY-MM-DD) → لحظة منتصف ليل القاهرة. للتواريخ اللي مش محتاجة ساعة (تاريخ الدفع). */
export function cairoDateToUtc(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  try { return zonedToUtc(value, '00:00', CAIRO_TZ).toISOString(); }
  catch { return null; }
}

export function cairoInputToUtc(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  try { const instant = zonedToUtc(value.slice(0, 10), value.slice(11), CAIRO_TZ).toISOString(); return cairoDateTimeInput(instant) === value ? instant : null; }
  catch { return null; }
}

/** اسم المنطقة الزمنية بالعربي (قرار الأب ٥:٣٦ م): القاهرة باسمها، وأي منطقة تانية «توقيت الأسرة» — مفيش معرف إنجليزي على الشاشة. */
export const zoneText = (tz: string | null | undefined): string => !tz ? 'مش محدد' : tz === CAIRO_TZ ? 'توقيت القاهرة' : 'توقيت الأسرة';

/** نص ساعة «HH:MM» (24 ساعة) بيتعرض 12 ساعة بـ ص/م — تحليل نصي بس، مفيش تحويل لحظة ولا توقيت متصفح (رِلي المنسق 2:32 م: التجارب والحصص 12 ساعة). نص مش مفهوم بيرجع زي ما هو. */
export function clock12Text(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const h = Number(m[1]);
  if (h > 23) return hhmm;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${h < 12 ? 'ص' : 'م'}`;
}

/** شهر محاسبي «YYYY-MM» بيتعرض بالاسم — تحليل نصي مثبت على UTC، مفيش تحويل لحظة (مقترح دوت لسجل التغييرات). */
export function periodMonthText(period: string, fallback = 'مش متاح'): string {
  if (!/^\d{4}-\d{2}$/.test(period)) return fallback;
  const d = new Date(period + '-01T00:00:00.000Z');
  if (!Number.isFinite(d.getTime())) return fallback;
  try { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'long' }).format(d); }
  catch { return fallback; }
}

export { invoicesText, overdueInvoicesText } from '../shared/arabic';

/** Common non-currency metric formatting (no conversion, calculation or missing-value substitution). */
const nf=new Intl.NumberFormat('ar-EG-u-nu-latn',{maximumFractionDigits:2});
export function numberText(n:number|null|undefined,signed=false){if(typeof n!=='number'||!Number.isFinite(n))return 'مش متاح';const rounded=Math.abs(n)<.005?0:n;return (signed&&rounded>0?'+':'')+nf.format(rounded);}
/** Percent text: the sign is added only when there is a value; unavailable stays plain «غير متاح». */
export const percentText=(n:number|null|undefined)=>typeof n==='number'&&Number.isFinite(n)?numberText(n)+'%':'مش متاح';
/** شكل الباقة بالعربي — مفتاحها (`m30_w2`) كود، والكود مش بيتعرض في شاشة عربية.
 *  مصدر واحد للشكل ده: شاشة ملخص الشهر وقايمة «محتاجين تقرير» بيكتبوا نفس الحاجة. */
export function packageText(minutes: number | null | undefined, lessonsPerWeek: number | null | undefined): string | null {
  if (typeof minutes !== 'number' || typeof lessonsPerWeek !== 'number') return null;
  return `${numberText(minutes)} دقيقة · ${numberText(lessonsPerWeek)} حصة/أسبوع`;
}
