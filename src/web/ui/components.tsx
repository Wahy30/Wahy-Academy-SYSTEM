import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Ref } from 'react';
import type { Permission } from '../../contracts/permissions';
import { ListLayoutCtx, usePageDescription } from '../page-description';
import type { Me } from '../api';
import { can } from '../access';
import { WEEKDAYS, type Label } from '../labels';
import { createPortal } from 'react-dom';
import { DateCalendar } from './date-picker';
import { cairoToday } from '../../shared/time';
import { ARABIC_MONTHS } from '../../shared/months';
import type { Resource } from '../useResource';
import { SkeletonRows } from './pending';
import { TableScroll } from '../list/TableScroll';
import { detailsText, errorText, GENERIC_ERROR_CODE, READ_FAIL_TEXT, READ_OFFLINE_TEXT, RETRY_LABEL, registeredText, type ErrorDetails, type UiErrorCode } from '../error-text';
import { reasonTextWithParams } from '../../shared/reason-text';
import type { ApiErrorReason } from '../../contracts/api';
import { formatDate } from '../format';
import { usePageTitle } from '../page-title';
import { RequiredMark } from '../form/FormField';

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
  // العنوان بيترسم دايمًا: في وضع الليست كان بيرجع null لما مفيش زرار، فالعنوان كان بيختفي من الـDOM
  // خالص (مش بس بصريًا) — يعني قارئ الشاشة كمان كان بيخسر عنوان الصفحة. `listLayout` بيحكم على
  // صف الأزرار بس، و`null` بقت للحالة الوحيدة اللي مفيش فيها عنوان ولا زرار أصلًا.
  if (!heading && !action) return null;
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
export function DataTable({children,label,caption,mobileCards=false,embedded=false,contentSized=false,tableClassName='lv-table',scrollClassName}:{children:ReactNode;label:string;/** عنوان مرئي جوه الجدول (`<caption>` حقيقي). لما يتحدد هو بيبقى الاسم الميسور للجدول بدل `aria-label` — مش الاتنين، عشان قارئ الشاشة ما يقراش نفس العنوان مرتين. */caption?:ReactNode;mobileCards?:boolean;embedded?:boolean;contentSized?:boolean;/** كلاس الجدول نفسه — الافتراضي `lv-table`؛ الشاشة اللي ليها ستايل جدول خاص بتمرّره بدل ما تكتب `<table>` بإيدها. */tableClassName?:string;/** كلاس حاوية السكرول بدل `screen-table-scroll` — للحاويات اللي ليها قواعد سكرول خاصة. */scrollClassName?:string}){const className=scrollClassName??(mobileCards?'screen-table-scroll mobile-cards':'screen-table-scroll');const listLayout=useContext(ListLayoutCtx);const table=<table className={tableClassName||undefined} aria-label={caption?undefined:label} data-density={listLayout?'list':undefined} data-sizing={contentSized?'content':undefined}>{caption?<caption>{caption}</caption>:null}{children}</table>;return embedded?<div className={className}>{table}</div>:<TableScroll label={label} className={className}>{table}</TableScroll>;}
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
export function FilterBar({ children, className }: { children: ReactNode; /** كلاس تخطيط من الشاشة (عرض الشريط، تكديس الحقول على الموبايل) — مش لتغيير شكل الحقل أو الزرار. */ className?: string }) { return <div className={className ? 'screen-filters ' + className : 'screen-filters'}>{children}</div>; }
/** خمس درجات معنى لكل السيستم (قرار ٨ ديسمبر ٢٠٢٦): أخضر = شغال/خلص · أصفر = محتاج انتباه · أحمر = ملغي/مرفوض · أزرق = معلوماتي · رمادي = محايد/لسه. */
export type { BadgeTone } from './status/tones';
import type { BadgeEmphasis, BadgeSize, BadgeTone } from './status/tones';
import { LinkButton } from './actions';
/**
 * الشارة الواحدة: خمس درجات وثلاث أحجام، واللون من tokens.css — مفيش لون شارة في أي شاشة.
 * soft هو الافتراضي في كل مكان. `emphasis="solid"` محجوز لحالة السجل في هيدره: واحدة في الصفحة،
 * وممنوع على خلية في جدول أو صف في قايمة (الاختبار status-badge-one-family بيحرس ده).
 * `wrap` للشارة اللي نصها طويل: بتلف على أكتر من سطر بدل ما تطفح بره الحبة. مش مفعّلة على أي شارة.
 */
export function StatusBadge({ children, tone, size = 'sm', emphasis = 'soft', title, wrap }: { children: ReactNode; tone?: BadgeTone; size?: BadgeSize; emphasis?: BadgeEmphasis; title?: string; wrap?: boolean }) { return <span className="screen-badge" data-tone={tone ?? 'neutral'} data-size={size} data-emphasis={emphasis} data-wrap={wrap ? 'true' : undefined} title={title}>{children}</span>; }
/** نفس الشكل بالحرف — الصفوف بقت من SkeletonRows المشتركة (مرحلة D) عشان أي جدول يستخدمها لوحده. */
export function LoadingState({ variant = 'skeleton', label = 'جارٍ التحميل…', className = '', as: Tag = 'p', colSpan }: {
  /** `text` = سطر الحالة بس، بنفس الوسم والصنف اللي كانت الشاشة بترسمهم — للحالات اللي مش تحميل ليست. */
  variant?: 'skeleton' | 'text';
  label?: string;
  className?: string;
  as?: 'p' | 'span' | 'main' | 'li' | 'td';
  /** لما `as="td"`: الخلية بتاخد عرض الجدول. */
  colSpan?: number;
} = {}) {
  // على صفحات الليست المحتوى بعرض الشاشة، فالهوامش الجانبية بتيجي من الكومبوننت نفسه مش من قاعدة على html.
  const listLayout = useContext(ListLayoutCtx);
  if (variant === 'text') return <Tag className={className || undefined} role="status" colSpan={Tag === 'td' ? colSpan : undefined}>{label}</Tag>;
  return <div className={listLayout ? 'loading-state loading-state--list' : 'loading-state'}><p role="status">{label}</p><SkeletonRows /></div>;
}
/** م٤: نسخة سجل مخزنة معروضة والطلب شغّال في الخلفية — بنقولها صريح بدل skeleton أو سكوت. */
export function UpdatingNotice({ show }: { show?: boolean }) {
  return show ? <p className="hint" role="status">بيتحدّث من النظام…</p> : null;
}
/** حالة فراغ. `className` افتراضيًا `hint` — الشاشات اللي بتكتب الحالة بلا صنف (أو بصنف تاني زي
 *  `reports-note`) بتمرّره صريح، فالشكل المرسوم مبيتغيرش والوسم بس هو اللي بيتوحّد (قرار المالك ٨ ديسمبر ٢٠٢٦). */
export function EmptyState({ message = 'مفيش بيانات مطابقة للبحث.', className = 'hint', as: Tag = 'p', colSpan, title }: { message?: string; className?: string; as?: 'p' | 'span' | 'li' | 'td'; /** لما `as="td"`: الخلية بتاخد عرض الجدول. */ colSpan?: number; /** عنوان قصير قبل الرسالة («مفيش بيانات للفترة») — `<strong>` قبل السطر، والحاوية مسؤولية الشاشة. */ title?: string }) {
  const line = <Tag className={className || undefined} role="status" colSpan={Tag === 'td' ? colSpan : undefined}>{message}</Tag>;
  return title ? <><strong>{title}</strong>{line}</> : line;
}
/** message must come from errorText or fixed UI copy, never raw API errors.
 *  QA الموبايل 5 ديسمبر: التنبيه كان بيطلع برة الشاشة لما المستخدم عامل سكرول (top=-733 عند scrollY=1056)،
 *  ومفيش زر إغلاق فبيفضل معروض. الحل: بعد أي خطأ بنجيب التنبيه في الشاشة ونركّز عليه، وفيه زر إغلاق ظاهر. */
/**
 * الشكل الوحيد المسموح للجديد (قرار المالك ٨ ديسمبر ٢٠٢٦): **كود مسجّل**، مش نص.
 * النص بيتجاب من `src/shared/error-text.ts`. ولو الكود مش مسجّل، بيتعرض الكود العام —
 * **مش النص الحر**، عشان الباب الخلفي يفضل مقفول.
 * `detail` تفصيل تحت السبب (نص السيرفر مثلًا)، ومش بديل عن السبب.
 */
type ErrorStateCode = { code: UiErrorCode | null; /** تفاصيل السيرفر (رقم المستند المانع): بتتحوّل لنص من `DETAILS_TEXT` وتاخد مكان نص الكود. */ details?: ErrorDetails; /** فشل تحميل (قراءة) مش كتابة: النص بيتغيّر لنص «حدّث الصفحة». */ read?: boolean; /** فشل شبكة (مش رفض سيرفر) — جاي من `api.ts` عن طريق الريسورس. */ network?: boolean; detail?: string; fixSteps?: [string, ...string[]]; message?: never; cause?: never; retry?: () => void };
/** @deprecated نص حر كسبب. بيتبدّل موضع موضع، و`scripts/error-text-guard.mjs` بيمنع زيادته. */
type ErrorStateCause = { cause: string; fixSteps?: [string, ...string[]]; message?: never; code?: never; detail?: string; retry?: () => void };
/** @deprecated الشكل الأقدم — رسالة واحدة. نفس القاعدة: القايمة بتنزل بس. */
type ErrorStateMessage = { message: string; fixSteps?: [string, ...string[]]; cause?: never; code?: never; detail?: string; retry?: () => void };
/** جسر واحد بين حالة الهوك المهيكلة ({code, text}) و`ErrorState`: كود مسجّل → نص السجل وخطواته،
 *  ومن غير كود → الرسالة نفسها (زي نص قاعدة العمل اللي السيرفر رجّعه). المواضع بتستخدمه بدل ما تكرر الشرط. */
export function MutationError({ state }: { state: { code?: UiErrorCode; text?: string; detail?: string; details?: ErrorDetails } | null }) {
  if (!state) return null;
  if (!state.code) return <ErrorState message={(state.text ?? state.detail ?? '').trim()} />;
  // D7 (٩ ديسمبر ٢٠٢٦): السبب بيتقال **مرة واحدة**. لو القاموس قدر يبني الجملة بمعاملات `details`
  // (أسماء التوقيتين في فرق التوقيت الصيفي)، فهي الأدق ومفيش داعي لنص السيرفر الحر تحتها — كان بيطلع
  // سطر تاني بنفس المعنى. ولما المعاملات ناقصة، السلوك زي ما هو: نص السجل وبعده التفصيل.
  const built = reasonTextWithParams(state.code as ApiErrorReason, state.details);
  return <ErrorState code={state.code} details={state.details} detail={built === undefined ? state.text : undefined} />;
}
export function ErrorState(props: ErrorStateCode | ErrorStateCause | ErrorStateMessage) {
  const codeKey = 'code' in props ? props.code : undefined;
  const message = 'message' in props ? props.message : 'cause' in props ? props.cause : undefined;
  // سقف الطول (عقد مع السيرفر ٨ ديسمبر ٢٠٢٦): detail تفصيل تحت السبب، مش رسالة. الطويل بيتقصّ.
  const detail = props.detail && props.detail.length > 300 ? props.detail.slice(0, 297) + '…' : props.detail;
  const steps = props.fixSteps ?? [];
  const retry = props.retry;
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
  }, [message, codeKey]);
  if (closed) return null;
  // كود مسجّل → نص السجل. كود مش مسجّل أو مفيش كود → الكود العام. النص الحر يبقى detail، مش السبب.
  // قراءة ولا كتابة؟ القراءة بتيجي من حقائق الريسورس (`read`/`network` من `api.ts`): قراءة + internal =
  // «مش قادر أعرض البيانات»، قراءة + شبكة = «مش قادر أوصل للنظام». الكتابة زي ما هي بالحرف: السجل الأول،
  // وبعده نص الكود. من غير الحقائق دي قراءة فاشلة كانت بتقرا كأن عملية كتابة مش مؤكدة.
  const read = 'read' in props ? props.read : undefined;
  const network = ('network' in props ? props.network : false) || offline;
  // تفاصيل السيرفر (رقم المستند المانع) أسبق من نص الكود: الحقيقة اللي السيرفر عارفها أهم من الجملة العامة.
  const fromDetails = detailsText('details' in props ? props.details : undefined);
  const text = fromDetails ?? (codeKey
    ? (read ? errorText({ code: codeKey, read: true, network }) : (registeredText(codeKey, 'details' in props ? props.details : undefined) ?? errorText({ code: codeKey, network })))
    : ((message ?? '').trim() || (offline ? READ_OFFLINE_TEXT : READ_FAIL_TEXT)));
  return <div className="screen-error" role="alert" tabIndex={-1} ref={ref}>
    {offline && <p className="screen-offline">مفيش اتصال بالإنترنت من الجهاز. اتأكد من الشبكة، وبعد ما ترجع اضغط «تحديث البيانات».</p>}
    <p>{text}</p>
    {detail && detail.trim() && detail.trim() !== text && <p className="screen-error-detail">{detail}</p>}
    {steps.length > 0 && <ol className="screen-error-steps">{steps.map((step, i) => <li key={i}>{step}</li>)}</ol>}
    {retry && <LinkButton type="button" onClick={retry}>{RETRY_LABEL}</LinkButton>}
    <LinkButton type="button" aria-label="إغلاق التنبيه" onClick={() => setClosed(true)}>إغلاق</LinkButton>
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
export function LabelSelect({ label, value, options, onChange, required, disabled, id, message, invalid, allowEmpty = true, emptyLabel = 'اختار', bare, autoFocus, onBlur, ariaLabel, describedBy, title, selectRef, className }: { label: string; value: string; options: readonly LabelSelectOption[]; onChange: (value: string) => void; required?: boolean; disabled?: boolean; id?: string; message?: string; allowEmpty?: boolean; /** نص الخيار الفاضي — بعض الشاشات بتقول «بدون حساب» بدل «اختار». */ emptyLabel?: string; bare?: boolean; autoFocus?: boolean; onBlur?: () => void; ariaLabel?: string; /** معرّف سطر سبب التعطيل — نفس اللي `reasonAttrs` بتعمله، بس على الحقل. */ describedBy?: string; /** سبب التعطيل كنص `title` (زيادة للديسكتوب؛ السطر الظاهر مسؤولية الشاشة). */ title?: string; /** الحقل فيه قيمة مرفوضة — بيعمل `aria-invalid` من غير سطر نص (شاشات كانت بتعلّم كده على `<select>` الخام). */ invalid?: boolean; /** مرجع على `<select>` نفسه — للفوكس على الحقل عند فتح الحوار. */ selectRef?: Ref<HTMLSelectElement>; /** كلاس على غلاف الليبل — لتخطيط الشاشة، مش لتغيير شكل الحقل. */ className?: string }) {
  // allowEmpty={false}: للاختيار اللي له قيمة افتراضية ومطلوب (زي دور المستخدم) — الخيار الفاضي بيسيب الفورم يبعت قيمة مالهاش معنى.
  // bare: الحقل جوه خلية الجدول، فبيتعرض الـselect لوحده والليبل بيبقى aria-label.
  const select = <select ref={selectRef} id={id} value={value} required={required} disabled={disabled} autoFocus={autoFocus} onBlur={onBlur} aria-label={ariaLabel ?? (bare ? label : undefined)} aria-invalid={message || invalid ? true : undefined} aria-describedby={describedBy} title={title} onChange={e => onChange(e.target.value)}>{allowEmpty && <option value="">{emptyLabel}</option>}{options.map(o => <option key={o.key} value={o.key} disabled={o.disabled} dir={o.dir} title={o.reason ?? undefined}>{o.label}</option>)}</select>;
  // النجمة من `RequiredMark` (٨ ديسمبر ٢٠٢٦): مكان واحد بيرسمها، وبتختفي لوحدها لو الحقل جوّه FormField.
  // الوضع `bare` مابيرسمش ليبل أصلًا (الليبل عنوان عمود الجدول)، فمفيش مكان لنجمة جنبه.
  if (bare) return <>{select}{message && <span className="field-error">{message}</span>}</>;
  return <label className={className}>{label}{required && <RequiredMark />}{select}{message && <span className="field-error">{message}</span>}</label>;
}
/** حقل تاريخ ووقت موحّد بتوقيت القاهرة (قرار المنسق 3:31 م): شكل واحد في كل الشاشات بدل حقول native متفرقة. */
export function CairoDateTimeField({ label, value, onChange, disabled, required }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean; required?: boolean }) {
  // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: بدل datetime-local الأصلي (اللي كان بيرسم بلغة الجهاز) — نفس الحقل
  // المشترك بوضع الوقت. العقد زي ما هو: القيمة ISO «YYYY-MM-DDTHH:mm».
  return <DateField label={label} value={value} onChange={onChange} disabled={disabled} required={required} withTime />;
}



// الحوار انتقل لـ src/web/ui/dialog.tsx (مرحلة D)؛ التصدير من هنا بيفضل زي ما هو للشاشات اللي بتستورده.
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
export function DateField({ label, value, onChange, min, max, required, disabled, readOnly, name, id, bare, invalid, error, withTime, describedBy, onBoundIssue }: { label: string; value: string; onChange: (isoDate: string) => void; min?: string; max?: string; required?: boolean; disabled?: boolean; readOnly?: boolean; name?: string; id?: string; bare?: boolean; invalid?: boolean; /** رسالة الخطأ اللي بتيجي من عقد الفورم (`form.field('x').error`) — نفس اللي بيحصل في `TextField`. */ error?: string; withTime?: boolean; describedBy?: string; onBoundIssue?: (issue: string | null) => void }) {
  // قرار ٨ ديسمبر ٢٠٢٦ (أحمد): تقويم الجهاز الأصلي بدل الكتابة اليدوية — النظام بيرسمه أحسن، وصيانته علينا للأبد لو رسمناه بإيدنا.
  // الشكل زي TextField (.field-shell) عشان ما يبقاش شكل تالت في الشاشة، وفوقه أيقونة تقويم ومسح.
  // data-date-field هوك ثابت للسيلكتورات والتستات: نص الواجهة والـplaceholder بيتغيّروا، الهوك بيقعد.
  // ٨ ديسمبر ٢٠٢٦ (تدقيق التحويلات): min/max بقوا عقد الكومبوننت مش سمة للمتصفح بس. الفورمات اللي فيها
  // noValidate بتتخطى تحقق المتصفح، فكان تاريخ برّه النطاق بيعدي وبيتحفظ. دلوقتي الحقل بيرفض القيمة بنفسه،
  // بيرجّع الحقل فاضي زي التاريخ المستحيل، وبيقول للمستخدم ليه بتنسيق الشاشة (`formatDate`) مش ISO خام.
  const auto = useId();
  const fieldId = id ?? auto;
  const [boundIssue, setBoundIssue] = useState<string | null>(null);
  const issueId = fieldId + '-bound';
  // معرّف رسالة العقد: الحقل بيوصف نفسه بيها، والشاشة مابترسمهاش بنفسها.
  const errorId = fieldId + '-error';
  // الحقل اللي فيه وقت بياخد «يوم + ساعة»، وmin/max بيتكتبوا يوم بس — فالمقارنة على اليوم.
  const dayOf = (v: string) => (withTime ? v.slice(0, 10) : v);
  // النطاق يوم دايمًا حتى لو جاله وقت من برّه: أول ١٠ حروف هي اليوم، والباقي مش بيفرق في المقارنة.
  const bound = (v?: string) => (v ? v.slice(0, 10) : '');
  const minDay = bound(min), maxDay = bound(max);
  const outOfRange = (v: string) => { const d = dayOf(v); return (!!minDay && d < minDay) || (!!maxDay && d > maxDay); };
  const rangeText = () => minDay && maxDay ? `التاريخ لازم يكون بين ${formatDate(minDay)} و${formatDate(maxDay)}.`
    : minDay ? `التاريخ لازم يكون من ${formatDate(minDay)} أو بعده.`
      : `التاريخ لازم يكون لحد ${formatDate(maxDay)}.`;
  // الشاشة اللي بترسم رسالتها بنفسها جنب الحقل لازم تعرف إن الكومبوننت شايل المشكلة،
  // وإلا المستخدم يشوف رسالتين على حقل واحد وواحدة منهم مش صح.
  const report = (issue: string | null) => { setBoundIssue(issue); onBoundIssue?.(issue); };
  // القيمة اللي برّه النطاق ما بتوصلش للشاشة: بنرجّع فاضي، والرسالة بتفضل معروضة لحد ما يختار تاريخ صح.
  const change = (raw: string) => {
    if (raw && outOfRange(raw)) { report(rangeText()); onChange(''); return; }
    report(null);
    onChange(raw);
  };
  // النطاق بيتغيّر من برّه (زي «إلى» اللي بياخد min من «من») — الرسالة القديمة ما تفضلش معلّقة على قيمة بقت صح.
  useEffect(() => { setBoundIssue(old => { if (!(old && (!!value && !outOfRange(value)))) return old; onBoundIssue?.(null); return null; }); }, [value, min, max]);
  // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م (سكرين شوت من #/issueInvoice): الحقل كان بيرسم تقويم المتصفح الأصلي —
  // mm/dd/yyyy، وتقويم إنجليزي، والمسح فوق الرقم، وأكتر من أيقونة. بقى PICKER: زر بيعرض يوم/شهر/سنة ويفتح
  // تقويم بتاعنا (date-picker.tsx)، وأيقونة واحدة، والمسح زر مستقل جانب القيمة مش فوقها. مفيش كتابة يدوية.
  // العقد زي ما هو: `data-date-field` هوك ثابت، والقيمة ISO، ونفس الـprops — ٥٣ مكان استخدام ما اتغيّرش.
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const today = cairoToday(new Date());
  const dayValue = withTime ? (value || '').slice(0, 10) : (value || '');
  const timeValue = /T(\d{2}:\d{2})/.exec(value || '')?.[1] ?? '';
  const close = (refocus: boolean) => { setOpen(false); if (refocus) triggerRef.current?.focus(); };
  // ٨ ديسمبر ٢٠٢٦ (سكرين شوت الستيدج): التقويم كان بيترسم جوه صندوق الحقل، فاتحشر في عرض الخانة (١٠٩px)
  // لما الحقل اتحط في خلية ضيقة. البوبوفر دلوقتي بيترندر في body بـposition:fixed وبيتقاس من زر الحقل،
  // فمفيش أي قاعدة من الأب (عرض/أقصى عرض/قصّ/تحويل) تقدر تضغطه — الحل مش عرض ثابت، ده فصل تام عن صندوق الحقل.
  const [calPos, setCalPos] = useState<{ top: number; left: number } | null>(null);
  const calEl = () => document.querySelector<HTMLElement>('.date-cal');
  useEffect(() => {
    if (!open) { setCalPos(null); return; }
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const w = calEl()?.offsetWidth || 328, h = calEl()?.offsetHeight || 340;
      const vw = window.innerWidth || 1024, vh = window.innerHeight || 768, gap = 6, pad = 8;
      const left = Math.max(pad, Math.min(rect.left, vw - w - pad));
      const below = rect.bottom + gap;
      const top = below + h > vh && rect.top - gap - h > pad ? rect.top - gap - h : Math.max(pad, Math.min(below, vh - h - pad));
      setCalPos({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open]);
  // القائمة بتتقفل بالضغط برّه — والبوبوفر بقى بره صندوق الحقل، فبنحسبه جزء من الحقل.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapRef.current?.contains(target) || calEl()?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  const input = <span className="field-shell date-field" ref={wrapRef}>
    <button ref={triggerRef} type="button" id={fieldId} className="date-field-trigger" data-date-field="" aria-label={label}
      aria-haspopup="dialog" aria-expanded={open} aria-required={required || undefined}
      aria-invalid={invalid || boundIssue || error ? true : undefined}
      aria-describedby={[boundIssue ? issueId : '', error ? errorId : '', describedBy ?? ''].filter(Boolean).join(' ') || undefined}
      disabled={disabled} onClick={() => { if (!readOnly) setOpen((prev) => !prev); }}>
      <span className={dayValue ? 'date-field-value' : 'date-field-value is-empty'} dir={dayValue ? 'ltr' : undefined}>{dayValue ? dmy(dayValue) : 'يوم/شهر/سنة'}</span>
      <svg className="date-field-icon" aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
    </button>
    {withTime ? <input className="date-field-time" type="time" step={60} aria-label={label + ' — الوقت'} value={timeValue} disabled={disabled} readOnly={readOnly} onChange={(e) => change(`${dayValue || today}T${e.target.value || '00:00'}`)} /> : null}
    {dayValue ? <button type="button" className="date-field-clear" aria-label={'مسح ' + label} disabled={disabled || readOnly} onClick={() => { report(null); onChange(''); }}>×</button> : null}
    {name ? <input type="hidden" name={name} value={value || ''} /> : null}
    {open ? createPortal(<DateCalendar value={dayValue} min={min} max={max} today={today} label={label}
      style={calPos ? { top: calPos.top, left: calPos.left } : { top: 0, left: 0 }}
      onPick={(day) => { if (!day) { report(null); onChange(''); close(true); return; } change(withTime ? `${day}T${timeValue || '00:00'}` : day); close(true); }}
      onClose={close} />, document.body) : null}
  </span>;
  const message = <>
    {/* مشكلة النطاق خطأ خانة زي أي خطأ تاني: تحت الحقل وبـaria-describedby. مفيش `role="alert"` هنا
        عشان منطقة التنبيه الوحيدة في الصفحة تفضل ملخص الفورم. */}
    {boundIssue ? <span className="field-error" id={issueId}>{boundIssue}</span> : null}
    {error ? <span className="field-error" id={errorId}>{error}</span> : null}
  </>;
  return bare ? <>{input}{message}</> : <label>{label}{required && <RequiredMark />}{input}{message}</label>;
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
  return <label>{label}{required && <RequiredMark />}<select value={value} required={required} onChange={e=>onChange(e.target.value)}><option value={emptyValue}>{placeholder}</option>{WEEKDAYS.map((day,i)=><option key={i} value={i}>{day}</option>)}</select></label>;
}
export function LocalStartTimeField({label,value,onChange,required,dir}:{label:string;value:string;onChange:(value:string)=>void;required?:boolean;dir?:'ltr'|'rtl'|'auto'}){
  return <label>{label}{required && <RequiredMark />}<input type="time" step={60} required={required} dir={dir} value={value} onChange={e=>onChange(e.target.value)}/></label>;
}

/** Controlled section navigation. Callers own allowed choices and screen state; not a record Notebook. */
export function SectionTabs<T extends string>({label,choices,active,onChange,disabled,reason,reasonId,sticky=false}:{label:string;choices:readonly (readonly [T,string])[];active:T;onChange:(value:T)=>void;/** كل التابات مقفولة (مثلًا أثناء تحرير غير محفوظ). */disabled?:boolean;/** سبب القفل: بيتوصّل بكل تاب (title + aria-describedby)، والسطر الظاهر مسؤولية الشاشة بنفس `reasonId`. */reason?:string|null;reasonId?:string;/** الشريط يلزق فوق عند التمرير على الديسكتوب (Settings). الافتراضي لأ. */sticky?:boolean}){
  const attrs=reason&&reasonId?{'aria-describedby':reasonId,title:reason}:{};
  return <nav className="section-tabs" data-sticky={sticky||undefined} aria-label={label}>{choices.map(([key,text])=><button key={key} type="button" aria-pressed={active===key} disabled={disabled} {...attrs} onClick={()=>onChange(key)}>{text}</button>)}</nav>;
}

