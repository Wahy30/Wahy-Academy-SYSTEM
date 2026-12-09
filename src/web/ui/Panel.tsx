import { createElement, useId, type FieldsetHTMLAttributes, type FormHTMLAttributes, type HTMLAttributes, type ReactNode, type Ref } from 'react';

/**
 * البانل الواحد (توحيد الكومبوننتس، ٨ ديسمبر ٢٠٢٦): كل صندوق محتوى في السيستم (كارت، بانل فواتير، بانل إعدادات…)
 * بيتكتب من هنا بدل `<section className="card">` بإيد. الشكل لسه بتاع كلاس العائلة (`variant`) زي ما كان بالحرف —
 * قرار توحيد شكل البانلات نفسه (لو اتاخد) بيبقى تعديل في الملف ده بس، مش في ١٤٥ موضع.
 *
 * `title` اختياري: لو موجود البانل بيرسم الهيدر (عنوان + تلميح + إجراء) ويتربط بيه بـ`aria-labelledby`.
 */
export const PANEL_CLASS = {
  card: 'card',
  billing: 'billing-panel',
  config: 'config-panel',
  'config-card': 'config-card',
  invoice: 'invoice-panel',
  reports: 'reports-panel',
  dash: 'dash-panel',
  'old-chat': 'old-chat-panel',
} as const;
export type PanelVariant = keyof typeof PANEL_CLASS;
type PanelTag = 'section' | 'article' | 'aside' | 'div' | 'form' | 'fieldset' | 'p';
type NativeProps = HTMLAttributes<HTMLElement> & Pick<FormHTMLAttributes<HTMLFormElement>, 'noValidate' | 'autoComplete' | 'method'> & Pick<FieldsetHTMLAttributes<HTMLFieldSetElement>, 'disabled' | 'name'>;
export type PanelProps = Omit<NativeProps, 'title'> & {
  as?: PanelTag;
  /** عائلة الشكل — أكتر من واحدة لما العنصر كان شايل كلاسين بانل مع بعض. `null` = من غير كلاس بانل (حالة مشروطة). */
  variant?: PanelVariant | readonly PanelVariant[] | null;
  title?: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  /** معرّف العنوان لو الشاشة محتاجاه ثابت (روابط داخلية/تستات). */
  titleId?: string;
  /** كلاس إضافي على `<header>` بتاع العنوان — كلاس عائلة الشاشة (`billing-panel-heading` …).
   *  الشكل لسه في CSS العائلة، والكومبوننت بيمسك التركيب. */
  headingClassName?: string;
  /** عنوان كطفل مباشر للبانل من غير `<header>` — للبانلات اللي CSS العائلة بتاعتها بيتوقع `h3` ابن مباشر
   *  (`.card > h3` · `.perm-area > h3`). مع `hint`/`action` مش مدعوم عن قصد: الشكل ده عنوان بس. */
  bareTitle?: boolean;
  ref?: Ref<HTMLElement>;
  children?: ReactNode;
  [data: `data-${string}`]: string | number | boolean | undefined;
};

export function Panel({ as = 'section', variant = 'card', className, title, hint, action, headingLevel = 3, titleId, headingClassName, bareTitle, children, ...rest }: PanelProps) {
  const autoId = useId();
  const variants = variant === null ? [] : typeof variant === 'string' ? [variant] : variant;
  const cls = [...variants.map(v => PANEL_CLASS[v]), className].filter(Boolean).join(' ') || undefined;
  const headingId = title !== undefined ? (titleId ?? (rest.id ? rest.id + '-title' : autoId)) : undefined;
  const bare = title !== undefined && bareTitle;
  const header = title !== undefined && !bare
    ? <header className={headingClassName}><div>{createElement('h' + headingLevel, { id: headingId }, title)}{hint ? <p className="hint">{hint}</p> : null}</div>{action}</header>
    : null;
  if (bare) {
    const bareHeading = createElement('h' + headingLevel, { id: headingId }, title);
    return createElement(as, { ...rest, className: cls, 'aria-labelledby': rest['aria-labelledby'] ?? headingId }, bareHeading, children);
  }
  return createElement(as, { ...rest, className: cls, 'aria-labelledby': rest['aria-labelledby'] ?? headingId }, header, children);
}
