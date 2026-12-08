import { useEffect, useId, useRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { useReasonLines } from '../reason-lines';
/** B8: سبب تعطيل الزرار لازم يبقى سطر ظاهر في الواجهة (الموبايل مفيهوش hover)، مش title بس. */
export function DisabledReason({ id, tone, children }: { id: string; tone?: 'warn'; children?: ReactNode }) {
  return <p id={id} role="status" className={tone === 'warn' ? 'disabled-reason warn' : 'disabled-reason'}>{children}</p>;
}
/** ربط الزرار بالسطر: aria-describedby لما فيه سبب، وtitle كزيادة للديسكتوب. */
export const reasonAttrs = (reason: string | null, id: string) => (reason ? { 'aria-describedby': id, title: reason } : {});

/**
 * قاعدة أحمد (7 ديسمبر 2026، بعد القياس): سبب الزرار المقفول **نص ظاهر** جنبه أو تحته، مش title بس —
 * الموبايل مفيهوش hover. الزرار وسطر السبب بيتولدوا من هنا، فمفيش شاشة تقدر تنسى السطر.
 *
 * قاعدة أحمد (7 ديسمبر 2026، بعد مراجعة الشكل): جوه شريط الحالة السطر **مش** بيتحط تحت الزرار.
 * الشريط صف أزرار بارتفاع واحد، وممنوع جواه أي نص متغير الطول — الأسباب بتتجمع في منطقة تحته
 * (FormStatusbar بيرسمها، سطر لكل زرار بيبدأ باسم الزرار). بره الشريط السطر بيفضل تحت الزرار زي الأول.
 */
export function ReasonedButton({ reason, reasonId, reasonLine = true, bare = false, buttonRef, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { reason: string | null; reasonId?: string; /** false = السبب يفضل مقروء للقارئ الصوتي بس ومش بيتعرض كسطر. */ reasonLine?: boolean; /** الزرار من غير الغلاف (`span.reasoned-button`) — للزرار اللي مستحيل يكون ليه سطر سبب. */ bare?: boolean; /** مرجع على الزرار نفسه (فوكس من الشاشة) — بيتدمج مع المرجع الداخلي. */ buttonRef?: Ref<HTMLButtonElement> }) {
  // المعرّف بيتولد هنا لو الشاشة ماديتهوش — فمفيش شاشة مضطرة تفكر في aria-describedby.
  const auto = useId();
  const id = reasonId ?? auto;
  const register = useReasonLines();
  const ref = useRef<HTMLButtonElement>(null);
  const label = typeof children === 'string' || typeof children === 'number' ? String(children) : null;
  // التسجيل بيحصل بترتيب الرندر، فسطور منطقة الأسباب بتطلع بنفس ترتيب الأزرار في الشريط.
  useEffect(() => {
    if (!register) return;
    const text = label ?? ref.current?.textContent?.trim() ?? '';
    register(reason ? { id, label: text, reason } : null, id);
    return () => register(null, id);
  }, [register, id, reason, label]);
  const setRef = (el: HTMLButtonElement | null) => {
    ref.current = el;
    if (typeof buttonRef === 'function') buttonRef(el);
    else if (buttonRef) (buttonRef as { current: HTMLButtonElement | null }).current = el;
  };
  const button = <button ref={setRef} {...rest} {...reasonAttrs(reason, id)}>{children}</button>;
  if (register || bare) return button;
  // السبب لما يختفي بصريًا لازم يفضل موجود في الشجرة: aria-describedby بيفضل شغال والقراءة الصوتية ما بتخسرش حاجة.
  return <span className="reasoned-button">{button}{reason ? (reasonLine ? <DisabledReason id={id}>{reason}</DisabledReason> : <span id={id} className="visually-hidden">{reason}</span>) : null}</span>;
}
