import { useId } from 'react';
import { FormNotices } from './FormNotices';
import { focusField } from './focus';
import { formMessage } from './messages';
import type { ValidationResult } from './validation';
import './form.css';

export type FormErrorSummaryProps = {
  /** نتيجة التحقق من العقد (`validateFields` أو `useValidatedForm`). */
  result: ValidationResult;
  /** عنوان الملخص — الافتراضي من كتالوج الرسايل. */
  title?: string;
  id?: string;
};

/**
 * ملخص أخطاء الفورم فوق الخانات: عنوان ثابت، سطر تلميح، وقائمة كل خانة ناقصة كرابط بينطّ لها
 * ويفوكس عليها ويبرزها.
 *
 * الرسم نفسه مش هنا: التنبيه بيرسمه `FormNotices` — نفس المكوّن اللي كل الشاشات بتستعمله، وعنصر
 * واحد بدور `alert` هو اللي قارئ الشاشة بيقوله. الملخص بيجمّع المحتوى بس (العنوان والتلميح واللينكات)
 * ويحطه في العنصر ده، فمفيش منطقة تنبيه تانية جانب اللي في `FormNotices`.
 *
 * مابيرسمش حاجة لو مفيش أخطاء، فالشاشة بتحطه في مكانه الثابت من غير شرط.
 */
export function FormErrorSummary({ result, title, id }: FormErrorSummaryProps) {
  const auto = useId();
  const summaryId = id ?? auto;
  const titleId = summaryId + '-title';
  if (result.errors.length === 0) return null;
  const heading = title ?? formMessage('summaryTitle', { label: '', value: '' });
  return <div className="wahy-form-error-summary" id={summaryId} data-wahy-form-error-summary="">
    <FormNotices label={heading} items={[{
      key: 'summary',
      tone: 'danger',
      role: 'alert',
      content: <>
        <p className="wahy-form-error-summary-title" id={titleId}>{heading}</p>
        <p className="wahy-form-error-summary-hint">{formMessage('summaryHint', { label: '', value: '' })}</p>
        <ul className="wahy-form-error-summary-list">
          {/* المفتاح بالمعرّف مش بالاسم: صفوف متكررة (أرقام تواصل، سطور توزيع) بتشارك نفس الاسم. */}
          {result.errors.map(error => <li key={error.id}>
            <a href={'#' + error.id} onClick={event => { event.preventDefault(); focusField(error.id); }}>{error.label}: {error.message}</a>
          </li>)}
        </ul>
      </>,
    }]} />;
  </div>;
}
