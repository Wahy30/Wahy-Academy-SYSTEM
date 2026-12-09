import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIELD_HIGHLIGHT_ATTRIBUTE, FIELD_HIGHLIGHT_MS, focusField, revealElement } from '../focus';

const scroll = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  scroll.mockReset();
  (Element.prototype as unknown as { scrollIntoView: typeof scroll }).scrollIntoView = scroll;
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('النط لخانة عندها خطأ', () => {
  it('بيفوكس الخانة وينزلها في الشاشة ويبرزها مؤقتًا', () => {
    document.body.innerHTML = '<form><input id="family-name" /></form>';
    const field = document.getElementById('family-name')!;
    expect(focusField('family-name')).toBe(field);
    expect(document.activeElement).toBe(field);
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' });
    expect(field.hasAttribute(FIELD_HIGHLIGHT_ATTRIBUTE)).toBe(true);
    vi.advanceTimersByTime(FIELD_HIGHLIGHT_MS);
    expect(field.hasAttribute(FIELD_HIGHLIGHT_ATTRIBUTE)).toBe(false);
  });

  it('مجموعة راديوهات: الفوكس على أول راديو، والإبراز على المجموعة', () => {
    document.body.innerHTML = '<div id="primary-group"><input type="radio" id="r1" name="p" /><input type="radio" id="r2" name="p" /></div>';
    const group = document.getElementById('primary-group')!;
    focusField('primary-group');
    expect(document.activeElement).toBe(document.getElementById('r1'));
    expect(group.hasAttribute(FIELD_HIGHLIGHT_ATTRIBUTE)).toBe(true);
  });

  it('خانة مش موجودة: مفيش استثناء ومفيش فوكس', () => {
    document.body.innerHTML = '<form><input id="other" /></form>';
    expect(focusField('missing-field')).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('مدة الإبراز صفر = من غير إبراز', () => {
    document.body.innerHTML = '<input id="amount" />';
    const field = document.getElementById('amount')!;
    focusField('amount', { highlightMs: 0 });
    expect(field.hasAttribute(FIELD_HIGHLIGHT_ATTRIBUTE)).toBe(false);
    expect(document.activeElement).toBe(field);
  });

  it('التمرير بيحترم «تقليل الحركة» في الجهاز', () => {
    document.body.innerHTML = '<input id="amount" />';
    revealElement(document.getElementById('amount')!, 'auto');
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
  });
});
