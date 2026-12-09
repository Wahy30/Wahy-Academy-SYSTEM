import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { FieldGroup } from '../ui/FieldGroup';

/**
 * `FieldGroup` مش بدائي شكلي: لازم يطلع نفس ماركب `<fieldset disabled>` بالحرف،
 * عشان تحويل العشرة مواضع مايغيّرش أي بيكسل (نفس الوسم، نفس الخصائص، مفيش كلاس).
 */
describe('FieldGroup markup', () => {
  it('مطابق حرفيًا لـ<fieldset disabled> مكتوب بإيد', () => {
    const withComponent = renderToStaticMarkup(<FieldGroup disabled><span>x</span></FieldGroup>);
    const byHand = renderToStaticMarkup(<fieldset disabled><span>x</span></fieldset>);
    expect(withComponent).toBe(byHand);
  });
  it('من غير disabled برضه مطابق', () => {
    expect(renderToStaticMarkup(<FieldGroup><span>x</span></FieldGroup>))
      .toBe(renderToStaticMarkup(<fieldset><span>x</span></fieldset>));
  });
});
