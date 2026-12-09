import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SectionTitle } from '../ui/SectionTitle';

/**
 * `SectionTitle` لازم يطلع نفس ماركب `<h3 class="wahy-section-title">` بالحرف في الافتراضي،
 * عشان إضافة `headingLevel`/`size` ما تغيّرش أي بيكسل في الأربع شاشات اللي بتستخدمه.
 */
describe('SectionTitle markup', () => {
  it('الافتراضي مطابق حرفيًا لـ<h3> مكتوب بإيد', () => {
    expect(renderToStaticMarkup(<SectionTitle>العنوان</SectionTitle>))
      .toBe(renderToStaticMarkup(<h3 className="wahy-section-title">العنوان</h3>));
  });
  it('id وclassName مطابقين', () => {
    expect(renderToStaticMarkup(<SectionTitle id="x" className="y">ع</SectionTitle>))
      .toBe(renderToStaticMarkup(<h3 id="x" className="wahy-section-title y">ع</h3>));
  });
  it('من غير size مفيش data-size', () => {
    expect(renderToStaticMarkup(<SectionTitle>ع</SectionTitle>)).not.toContain('data-size');
  });
  it('headingLevel بيغيّر الوسم بس', () => {
    expect(renderToStaticMarkup(<SectionTitle headingLevel={2}>ع</SectionTitle>))
      .toBe(renderToStaticMarkup(<h2 className="wahy-section-title">ع</h2>));
    expect(renderToStaticMarkup(<SectionTitle headingLevel={4}>ع</SectionTitle>))
      .toBe(renderToStaticMarkup(<h4 className="wahy-section-title">ع</h4>));
  });
  it('size بيطلع data-size', () => {
    expect(renderToStaticMarkup(<SectionTitle size="sm">ع</SectionTitle>))
      .toBe(renderToStaticMarkup(<h3 className="wahy-section-title" data-size="sm">ع</h3>));
  });
});
