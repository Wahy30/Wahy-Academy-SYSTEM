import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Permission } from '../contracts/permissions';
import { ListLayoutCtx, usePageDescription } from './page-description';
import type { Me } from './api';
import { can } from './access';
import { WEEKDAYS, type Label } from './labels';
import { ARABIC_MONTHS } from '../shared/months';
import type { Resource } from './useResource';
import { SkeletonRows } from './pending';
import { TableScroll } from './list/TableScroll';
import { READ_FAIL_TEXT, READ_OFFLINE_TEXT } from './error-text';
import { usePageTitle } from './page-title';

export function PermissionGate({ me, permission, children }: { me: Me; permission: Permission; children: ReactNode }) {
  return can(me, permission) ? <>{children}</> : null;
}
/**
 * هيدر الشاشة: الوصف والأزرار. اسم الصفحة مابيتكتبش هنا — مكانه الشريط (م٣، نهج أودو:
 * الشريط بيقول انت فين، والعنوان الكبير — لو موجود — بيقول السجل إيه).
 * `title` بيفضل اختياري للشاشات اللي عنوانها الكبير اسم سجل أو حالة، وبتتحول لمسارات في م٤.
 */
export function PageHeader({ title, action, children }: { title?: string; action?: ReactNode; children?: ReactNode }) {
  // العنوان: اللي الشاشة بتمرره (اسم سجل/حالة)، وإلا اسم المسار نفسه من الشل — مصدر واحد مع الشريط.
  const routeTitle = usePageTitle();
  const heading = title ?? routeTitle ?? undefined;
  // الوصف بيروح لشريط التحكم (تحت المسار) لما يكون موجود؛ الشاشات اللي مالهاش شريط بتطبعها زي الأول.
  const listLayout = useContext(ListLayoutCtx);
  const inPanel = usePageDescription(listLayout ? null : children);
  // صفحة الليست: العنوان في المسار والوصف مش بيتعرض، فلو مفيش زرار الهيدر مالوش وجود (من غير فراغ فوق الجدول).
  if (listLayout && !action) return null;
  return <header className={listLayout ? 'screen-heading screen-heading--list' : 'screen-heading'}><div>{heading && <h2 className={listLayout ? undefined : 'screen-title'}>{heading}</h2>}{!inPanel && !listLayout && children}</div>{action}</header>;
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
/** اسم مقروء، والمعرف الكامل صغير وتانوي (مقطوع بنقط في الشاشة، كامل في title والنص). */
export function NamedId({ name, id }: { name?: string | null; id: string }) { return name ? <><bdi dir="auto">{name}</bdi> <small className="cell-id named-id" dir="ltr" title={id}>{id}</small></> : <span className="cell-id named-id named-id-only" dir="ltr" title={id}>{id}</span>; }
export function NameText({ children }: { children: ReactNode }) {
  const raw = children === '[REDACTED]' ? 'مخفي بطلب صاحبه' : (children ?? 'بدون اسم');
  // اسم من غير أي حرف أو رقم (رموز بس زي «@@@» أو «---») مش اسم — بيتعامل كـ«بدون اسم».
  const text = typeof raw === 'string' && !/[A-Za-z0-9\u0600-\u06FF]/.test(raw) ? 'بدون اسم' : raw;
  return <bdi dir="auto">{text}</bdi>;
} // '[REDACTED]' = القيمة المخزنة لأسرة اتمسحت بطلب (Gemini 78)
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export function DataTable({children,label,mobileCards=false,embedded=false,contentSized=false}:{children:ReactNode;label:string;mobileCards?:boolean;embedded?:boolean;contentSized?:boolean}){const className=mobileCards?'screen-table-scroll mobile-cards':'screen-table-scroll';const listLayout=useContext(ListLayoutCtx);const table=<table aria-label={label} data-density={listLayout?'list':undefined} data-sizing={contentSized?'content':undefined}>{children}</table>;return embedded?<div className={className}>{table}</div>:<TableScroll label={label} className={className}>{table}</TableScroll>;}
/** رفع ملف: زرار بشكل النظام + اسم الملف. الكونترول الخام بيطلع بالإنجليزي جوه واجهة عربية، فبيتخبى بصريًا والزرار بيفتحه. */
export function FileField({ label, accept, disabled, onFile }: { label: string; accept?: string; disabled?: boolean; onFile: (file: File) => void }) {
  const [name, setName] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  return <div className="file-field">
    <button type="button" disabled={disabled} onClick={() => input.current?.click()}>{name ? 'تغيير الملف' : 'اختيار ملف'}</button>
    <input ref={input} className="file-field-input" type="file" accept={accept} disabled={disabled} aria-label={label} tabIndex={-1}
      onChange={e => { const f = e.target.files?.[0] ?? null; e.target.value = ''; setName(f?.name ?? null); if (f) onFile(f); }} />
    <span className="file-field-name" dir="auto">{name ? <bdi dir="ltr">{name}</bdi> : 'مافيش ملف مختار'}</span>
  </div>;
}
export function FilterBar({ children }: { children: ReactNode }) { return <div className="screen-filters">{children}</div>; }
/** خمس درجات معنى لكل السيستم (قرار ٨ ديسمبر ٢٠٢٦): أخضر = شغال/خلص · أصفر = محتاج انتباه · أحمر = ملغي/مرفوض · أزرق = معلوماتي · رمادي = محايد/لسه. */
export type { BadgeTone } from './status/tones';
import type { BadgeEmphasis, BadgeSize, BadgeTone } from './status/tones';
/**
 * الشارة الواحدة: خمس درجات وثلاث أحجام، واللون من tokens.css — مفيش لون شارة في أي شاشة.
 * soft هو الافتراضي في كل مكان. `emphasis="solid"` محجوز لحالة السجل في هيدره: واحدة في الصفحة،
 * وممنوع على خلية في جدول أو صف في قايمة (الاختبار status-badge-one-family بيحرس ده).
 */
export function StatusBadge({ children, tone, size = 'sm', emphasis = 'soft', title }: { children: ReactNode; tone?: BadgeTone; size?: BadgeSize; emphasis?: BadgeEmphasis; title?: string }) { return <span className="screen-badge" data-tone={tone ?? 'neutral'} data-size={size} data-emphasis={emphasis} title={title}>{children}</span>; }
/** نفس الشكل بالحرف — الصفوف بقت من SkeletonRows المشتركة (مرحلة D) عشان أي جدول يستخدمها لوحده. */
export function LoadingState() {
  // على صفحات الليست المحتوى بعرض الشاشة، فالهوامش الجانبية بتيجي من الكومبوننت نفسه مش من قاعدة على html.
  const listLayout = useContext(ListLayoutCtx);
  return <div className={listLayout ? 'loading-state loading-state--list' : 'loading-state'}><p role="status">جارٍ التحميل…</p><SkeletonRows /></div>;
}
/** م٤: نسخة سجل مخزنة معروضة والطلب شغّال في الخلفية — بنقولها صريح بدل skeleton أو سكوت. */
export function UpdatingNotice({ show }: { show?: boolean }) {
  return show ? <p className="hint" role="status">بيتحدّث من النظام…</p> : null;
}
export function EmptyState({ message = 'مفيش بيانات مطابقة للبحث.' }: { message?: string }) { return <p className="hint" role="status">{message}</p>; }
/** message must come from errorText or fixed UI copy, never raw API errors.
 *  QA الموبايل 5 ديسمبر: التنبيه كان بيطلع برة الشاشة لما المستخدم عامل سكرول (top=-733 عند scrollY=1056)،
 *  ومفيش زر إغلاق فبيفضل معروض. الحل: بعد أي خطأ بنجيب التنبيه في الشاشة ونركّز عليه، وفيه زر إغلاق ظاهر. */
export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [closed, setClosed] = useState(false);
  // فشل الشبكة (7 ديسمبر): لو الجهاز نفسه فاصل عن الإنترنت، بنقولها صريح جنب نص الخطأ بدل ما
  // الموظف يدوّر على سبب في النظام. الرسالة الخاصة بالشاشة بتفضل زي ما هي — بنضيف مش بنستبدل.
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const on = () => setOffline(false), off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  useEffect(() => {
    setClosed(false);
    const el = ref.current;
    if (!el) return;
    // التنبيه لازم يبقى في الشاشة بعد أي خطأ (QA الموبايل 5 ديسمبر). السكرول بيتم بعد ما الصفحة ترسم،
    // والتركيز بيتاخد بس لو مفيش حاجة تانية متحددة: تحقق الحقول بيحدد الخانة الناقصة، فمنسحبهاش منه.
    const timer = setTimeout(() => {
      if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const active = document.activeElement;
      if (!active || active === document.body || active === el) el.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [message]);
  if (closed) return null;
  const text = (message ?? '').trim() || (offline ? READ_OFFLINE_TEXT : READ_FAIL_TEXT);
  return <div className="screen-error" role="alert" tabIndex={-1} ref={ref}>
    {offline && <p className="screen-offline">مفيش اتصال بالإنترنت من الجهاز. اتأكد من الشبكة، وبعد ما ترجع اضغط «تحديث البيانات».</p>}
    <p>{text}</p>
    {retry && <button type="button" className="link" onClick={retry}>تحديث البيانات</button>}
    <button type="button" className="link" aria-label="إغلاق التنبيه" onClick={() => setClosed(true)}>إغلاق</button>
  </div>;
}
/** صفحة/قسم مش متاح (بند ٤، ٨ ديسمبر ٢٠٢٦): صيغة واحدة لكل بلوك صلاحية في السيستم — السبب، وإيه اللي محتاجه
 *  المستخدم. بتاخد شكل `.screen-error` المشترك (نفس الحدود والخلفية واللون من tokens.css)، لكن من غير زر إغلاق:
 *  ده بلوك محتوى، وإغلاقه بيسيب الشاشة فاضية. «need» جوه نفس الصندوق تحت السبب — السبب والحل حاجة واحدة.
 *  «need» بيسمّي الصلاحية بالاسم اللي في شاشة الصلاحيات، مش «محتاج صلاحية» عامة.
 *  variant="section" للتاب/القسم اللي عنوانه من بره (مفيش <section> ولا عنوان)، و«title» للصفحة اللي عنوانها منها. */
export function UnavailablePage({ title, reason = 'الصفحة مش متاحة لحسابك.', need, variant = 'page' }: { title?: string; reason?: string; need?: string; variant?: 'page' | 'section' }) {
  const box = <div className="screen-error" role="alert"><p>{reason}</p>{need && <p>{need}</p>}</div>;
  return variant === 'section' ? box : <section>{title && <h2>{title}</h2>}{box}</section>;
}
/** عزل اتجاه لمدى رقمي (طلب أحمد 5 ديسمبر): «1-80 من 181» كانت بتتقرا «80-1» لأن الرقمين والشرطة واقعين في نص عربي.
 *  LRI (U+2066) و PDI (U+2069) بيعزلوا الرقم فترتيبه بيتحسب لوحده جوه أي اتجاه، من غير ما نغيّر اتجاه السطر. */
export const ltrIsolate = (value: string | number) => `\u2066${value}\u2069`;
/** أي مدى رقمي في السيستم يترسم من هنا: «من» و«إجمالي» برة العزل، والرقمين جواه. */
export function NumRange({ from, to, total, separator = 'من', suffix }: { from: string | number; to: string | number; total?: string | number; separator?: string; suffix?: string }) {
  return <span className="num-range">{ltrIsolate(`${from}-${to}`)}{total === undefined ? null : ` ${separator} ${ltrIsolate(total)}`}{suffix ? ` ${suffix}` : null}</span>;
}
/** خيار `LabelSelect`: نفس شكل خيارات الكتالوج، وبياخد نفس خصائص `<option>` اللي كانت بتتكتب بالإيد. */
export type LabelSelectOption = Pick<Label, 'key' | 'label'> & {
  /** خيار مش متاح دلوقتي — بيتعرض معطّل مش مخفي، عشان المستخدم يعرف إنه موجود وليه واقف. */
  disabled?: boolean;
  /** سبب التعطيل: بيتحط `title` على الخيار. */
  reason?: string | null;
  /** اتجاه نص الخيار (أسماء أجنبية جوّا واجهة عربية). */
  dir?: 'rtl' | 'ltr' | 'auto';
};
export function LabelSelect({ label, value, options, onChange, required, disabled, id, message, invalid, allowEmpty = true, emptyLabel = 'اختار', bare, autoFocus, onBlur, ariaLabel, describedBy, title }: { label: string; value: string; options: readonly LabelSelectOption[]; onChange: (value: string) => void; required?: boolean; disabled?: boolean; id?: string; message?: string; allowEmpty?: boolean; /** نص الخيار الفاضي — بعض الشاشات بتقول «بدون حساب» بدل «اختار». */ emptyLabel?: string; bare?: boolean; autoFocus?: boolean; onBlur?: () => void; ariaLabel?: string; /** معرّف سطر سبب التعطيل — نفس اللي `reasonAttrs` بتعمله، بس على الحقل. */ describedBy?: string; /** سبب التعطيل كنص `title` (زيادة للديسكتوب؛ السطر الظاهر مسؤولية الشاشة). */ title?: string; /** الحقل فيه قيمة مرفوضة — بيعمل `aria-invalid` من غير سطر نص (شاشات كانت بتعلّم كده على `<select>` الخام). */ invalid?: boolean }) {
  // allowEmpty={false}: للاختيار اللي له قيمة افتراضية ومطلوب (زي دور المستخدم) — الخيار الفاضي بيسيب الفورم يبعت قيمة مالهاش معنى.
  // bare: الحقل جوه خلية الجدول، فبيتعرض الـselect لوحده والليبل بيبقى aria-label.
  const select = <select id={id} value={value} required={required} disabled={disabled} autoFocus={autoFocus} onBlur={onBlur} aria-label={ariaLabel ?? (bare ? label : undefined)} aria-invalid={message || invalid ? true : undefined} aria-describedby={describedBy} title={title} onChange={e => onChange(e.target.value)}>{allowEmpty && <option value="">{emptyLabel}</option>}{options.map(o => <option key={o.key} value={o.key} disabled={o.disabled} dir={o.dir} title={o.reason ?? undefined}>{o.label}</option>)}</select>;
  if (bare) return <>{select}{message && <span className="field-error">{message}</span>}</>;
  return <label>{label}{select}{message && <span className="field-error">{message}</span>}</label>;
}
/** حقل تاريخ ووقت موحّد بتوقيت القاهرة (قرار المنسق 3:31 م): شكل واحد في كل الشاشات بدل حقول native متفرقة. */
export function CairoDateTimeField({ label, value, onChange, disabled, required }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean; required?: boolean }) {
  return <label>{label}<input type="datetime-local" dir="ltr" step={60} required={required} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}



// الحوار انتقل لـ src/web/dialog.tsx (مرحلة D)؛ التصدير من هنا بيفضل زي ما هو للشاشات اللي بتستورده.
export { ConfirmDialog } from './dialog';

/** تاريخ بالمصري: العرض dd/mm/yyyy واللي بيتخزن ISO. حقل التاريخ الأصلي كان بيعرض mm/dd/yyyy حسب لغة المتصفح (QA 4 Dec 2026).
 *  مشترك بين كل شاشات الحسابات — نسخة واحدة بس (Phase G: شاشة الصرف الإعلاني بقت تستخدمه). */
export const dmy = (isoDate: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate); return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate; };
/** تاريخ موجود فعلًا في التقويم: 31/02 مش تاريخ، ولازم مايتكتبش في الدفاتر (QA 5 ديسمبر). */
export const realDate = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
};
export const toIso = (text: string) => {
  const s = text.trim();
  // بنكتب dd/mm/yyyy، وبنسيب ISO يعدّي كمان (لزق أو تعبئة من كود) — العرض بيتظبط لوحده عند الخروج من الحقل.
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return realDate(s) ? s : '';
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (!m) return '';
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  return realDate(iso) ? iso : '';
};
export function DateField({ label, value, onChange, min, max, required, disabled, id, bare, invalid }: { label: string; value: string; onChange: (isoDate: string) => void; min?: string; max?: string; required?: boolean; disabled?: boolean; id?: string; bare?: boolean; invalid?: boolean }) {
  const [text, setText] = useState(dmy(value));
  // فورم بيتبني قبل ما بيانات السجل توصل: القيمة بتيجي بعد أول رندر، والحقل لازم يتبعها
  // (باج 8 ديسمبر 2026: مسودة مصروف مخزّنة 07/12 كانت بتتعرض 08/12 = تاريخ النهارده).
  useEffect(() => { setText(dmy(value)); }, [value]);
  const typed = text.trim().length > 0, bad = typed && !toIso(text);
  const input = <input id={id} dir="ltr" inputMode="numeric" placeholder="يوم/شهر/سنة" pattern="\d{2}/\d{2}/\d{4}|\d{4}-\d{2}-\d{2}" aria-label={label} required={required} disabled={disabled} aria-invalid={invalid || bad ? true : undefined} value={text}
    onChange={(e) => { const v = e.target.value; setText(v); const iso = toIso(v); if (iso === '') { onChange(''); return; } if (min && iso < min) return; if (max && iso > max) return; onChange(iso); }}
    onBlur={() => { const iso = toIso(text); setText(iso === '' ? dmy(value) : dmy(iso)); }} />;
  // QA 5 ديسمبر: الصيغة مش مفهومة أو اليوم مش موجود — الرسالة مقروءة لقارئ الشاشة كمان
  // قرار ٧ ديسمبر ٢٠٢٦: التلميح يظهر والحقل فاضي أو الكتابة غلط، ويختفي لما التاريخ يبقى صح (الشاشات فيها ٤ تواريخ فالتلميح تحت كل واحد تقيل).
  const hint = bad
    ? <span className="hint" role="alert" aria-live="polite">التاريخ ده مش موجود في التقويم. اكتب تاريخ حقيقي يوم/شهر/سنة زي 05/12/2026.</span>
    : typed ? null : <span className="hint">يوم/شهر/سنة — مثال 05/12/2026</span>;
  // bare: الحقل جوه FormField (اللي بيعمل الـlabel والـhtmlFor)، فمبنكررش الليبل هنا.
  return bare ? <>{input}{hint}</> : <label>{label}{input}{hint}</label>;
}

/** «2026-11» ← «نوفمبر 2026». نفس قاعدة `arabicMonthText` في shared/arabic، وبتتعرّف هنا كمان عشان الشاشات
 * ما تستوردش ملف العربي الكامل: الاستيراد من `shared/arabic` في تشانك التقارير كان بيسحب التشانك جوه تشانك الدخول. */
export const monthLabel = (period: string): string => {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return period;
  const n = Number(m[2]);
  return n >= 1 && n <= 12 ? `${ARABIC_MONTHS[n - 1]} ${m[1]}` : period;
};

/** اختيار الشهر بالعربي: «نوفمبر 2026» — القيمة `YYYY-MM`. بيحل إن المتصفح كان بيعرض الشهر بلغة الجهاز («November 2026») أو «2026-11». */
export function MonthField({ label, value, onChange, from, to }: { label: string; value: string; onChange: (month: string) => void; from?: number; to?: number }) {
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  const now = new Date(), year = m ? Number(m[1]) : now.getUTCFullYear();
  const month = m ? Math.min(Math.max(Number(m[2]), 1), 12) : now.getUTCMonth() + 1;
  const first = Math.min(from ?? now.getUTCFullYear() - 3, year), last = Math.max(to ?? now.getUTCFullYear() + 1, year);
  const years: number[] = []; for (let y = first; y <= last; y++) years.push(y);
  const set = (y: number, mo: number) => onChange(`${y}-${String(mo).padStart(2, '0')}`);
  return <label>{label}<span className="month-field">
    <select aria-label={label + ' — الشهر'} value={month} onChange={(e) => set(year, Number(e.target.value))}>{ARABIC_MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}</select>
    <select aria-label={label + ' — السنة'} value={year} onChange={(e) => set(Number(e.target.value), month)}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
  </span></label>;
}

/** Shared resource presentation; does not change fetch, retry or domain visibility policies. */
export function ResourceResult<T>({resource,reload,children,wrapError,wrapLoading}:{resource:Resource<T>;reload:()=>void;children:(data:T)=>ReactNode;wrapError?:(state:ReactNode)=>ReactNode;wrapLoading?:(state:ReactNode)=>ReactNode}){
  if(resource.status==='error'){const state=<ErrorState message={resource.message} retry={reload}/>;return <>{wrapError?wrapError(state):state}</>;}
  if(resource.status==='ready')return <>{children(resource.data)}</>;
  const state=<LoadingState/>;return <>{wrapLoading?wrapLoading(state):state}</>;
}
/** Local wall-clock fields; no timezone conversion or validation is performed here. Domain owns sentinels and validation. */
export function WeekdaySelect({label,value,onChange,placeholder='اختار',emptyValue='',required}:{label:string;value:string|number;onChange:(value:string)=>void;placeholder?:string;emptyValue?:string|number;required?:boolean}){
  return <label>{label}<select value={value} required={required} onChange={e=>onChange(e.target.value)}><option value={emptyValue}>{placeholder}</option>{WEEKDAYS.map((day,i)=><option key={i} value={i}>{day}</option>)}</select></label>;
}
export function LocalStartTimeField({label,value,onChange,required,dir}:{label:string;value:string;onChange:(value:string)=>void;required?:boolean;dir?:'ltr'|'rtl'|'auto'}){
  return <label>{label}<input type="time" step={60} required={required} dir={dir} value={value} onChange={e=>onChange(e.target.value)}/></label>;
}

/** Controlled section navigation. Callers own allowed choices and screen state; not a record Notebook. */
export function SectionTabs<T extends string>({label,className,choices,active,onChange}:{label:string;className:string;choices:readonly (readonly [T,string])[];active:T;onChange:(value:T)=>void}){
  return <nav className={className} aria-label={label}>{choices.map(([key,text])=><button key={key} type="button" aria-pressed={active===key} onClick={()=>onChange(key)}>{text}</button>)}</nav>;
}

/** سطر عدّاد واحد لكل قايمة: «معروض 1-100 من 272 حصة» و«عرض المزيد» إجراء في نفس السطر.
 *  عيب 8 ديسمبر (قياس lessons): كان فيه سطرين `role="status"` لنفس المعلومة — واحد بيقول العدّاد
 *  والتاني بيقول نفس العدّاد + زر «عرض المزيد» — فقارئ الشاشة كان بيعلن العدّاد مرتين. دلوقتي سطر واحد
 *  و`role="status"` واحد، والخطأ (لو حصل) إعلان منفصل `role="alert"` مش جوه الـstatus. */
export function ListCountLine({shown,total,unit,onMore,moreBusy=false,moreError=false,noMoreNote}:{shown:number;total?:number;unit:string;onMore?:()=>void;moreBusy?:boolean;moreError?:boolean;noMoreNote?:string}){
  const showCount=total!==undefined&&total>shown;
  if(!showCount&&!onMore&&!noMoreNote)return null;
  const range=ltrIsolate(`${shown?'1':'0'}-${shown}`);
  return <>{<p role="status" className="hint">
    {showCount?<>معروض {range} من {ltrIsolate(String(total))} {unit}</>:<>معروض {range} {unit}</>}
    {onMore?<>، <button type="button" className="link" disabled={moreBusy} onClick={onMore}>{moreBusy?'جاري التحميل…':'عرض المزيد'}</button></>:null}
    {noMoreNote?<> — {noMoreNote}</>:null}
  </p>}{moreError?<span role="alert" className="hint">تعذر تحميل المزيد. جرّب تاني.</span>:null}</>;
}
